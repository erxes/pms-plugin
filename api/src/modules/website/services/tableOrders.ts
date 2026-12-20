import type { PluginMember } from '@erxes/plugin-sdk';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { lockKey, type Tx } from '#/db/client.ts';
import { type GuestOrderLine, guestOrders } from '#/db/schema/guestOrders.ts';
import { properties } from '#/db/schema/property.ts';
import { outletHalls, outletItems, outlets, outletTables } from '#/db/schema/restaurant.ts';
import { checkLines } from '#/db/schema/checks.ts';
import { invoiceKey } from '#/modules/folios/services/invoices.ts';
import { paymentChoiceOf } from '#/modules/folios/services/gateways.ts';
import { assertMethodOn } from '#/modules/folios/services/record.ts';
import { lockFolio, openFolio } from '#/modules/folios/models/model.ts';
import { loadProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import { loadPricing } from '#/modules/pricing/evaluate.ts';
import { fulfilOrder } from '#/modules/restaurant/services/guestOrders.ts';
import { anyGoods, guestOrderDoc } from '#/modules/restaurant/services/stock.ts';
import { placeAt } from '#/modules/stock/places.ts';
import { touchDoc } from '#/modules/stock/documents.ts';
import { confirmDue } from '#/modules/pricing/confirm.ts';
import { priceBasket } from '#/modules/restaurant/services/menuPrices.ts';
import { priced } from '#/modules/folios/procedures/charges.ts';
import { fail, found } from '#/lib/errors.ts';
import { inLanguage, type Language } from '#/lib/translations.ts';
import { Id, IdempotencyKey } from '#/lib/validation.ts';
import { type Site } from '../middleware/site.ts';
import { recentInvoiceOf } from '../procedures/reservations.ts';

/** A guest has this long to pay an order before it lapses. */
const PAY_MINUTES = 15;

/** The whole minutes an order has left to be paid in; under one, it is expired. */
const minutesLeft = (order: typeof guestOrders.$inferSelect) =>
  Math.floor((order.expiresAt.getTime() - Date.now()) / 60_000);

/** A table of the website's property, at an outlet open for orders; NOT_FOUND otherwise. */
export const tableOf = async (tx: Tx, current: Site, tableId: string) =>
  found(
    (
      await tx
        .select({
          id: outletTables.id,
          name: outletTables.name,
          hallName: outletHalls.name,
          hallTranslations: outletHalls.translations,
          outletId: outlets.id,
          outletName: outlets.name,
          outletTranslations: outlets.translations,
          propertyId: outlets.propertyId,
          currency: properties.currency,
        })
        .from(outletTables)
        .innerJoin(outletHalls, eq(outletHalls.id, outletTables.hallId))
        .innerJoin(outlets, eq(outlets.id, outletTables.outletId))
        .innerJoin(properties, eq(properties.id, outlets.propertyId))
        .where(
          and(
            eq(outletTables.id, tableId),
            eq(outletTables.active, true),
            eq(outlets.active, true),
            eq(outlets.propertyId, current.propertyId),
          ),
        )
    )[0],
    'outlet_table',
  );

export const dishesOf = (tx: Tx, outletId: string) =>
  tx
    .select({
      id: outletItems.id,
      productId: outletItems.productId,
      name: outletItems.name,
      description: outletItems.description,
      translations: outletItems.translations,
      categoryId: outletItems.categoryId,
      imageId: outletItems.imageId,
      price: outletItems.price,
      prepMinutes: outletItems.prepMinutes,
      dietary: outletItems.dietary,
    })
    .from(outletItems)
    .where(and(eq(outletItems.outletId, outletId), eq(outletItems.active, true)))
    .orderBy(asc(outletItems.name));

/** Where a paid order is: its dishes' slowest step in the kitchen. */
const kitchenOf = async (tx: Tx, checkId: string) => {
  const lines = await tx
    .select({ status: checkLines.status })
    .from(checkLines)
    .where(eq(checkLines.checkId, checkId));

  if (lines.every((line) => line.status === 'served')) return 'served' as const;

  return lines.every((line) => line.status !== 'sent')
    ? ('ready' as const)
    : ('preparing' as const);
};

export const orderOf = async (tx: Tx, current: Site, id: string) => {
  const [order] = await tx
    .select()
    .from(guestOrders)
    .where(and(eq(guestOrders.id, id), eq(guestOrders.propertyId, current.propertyId)));

  return found(order, 'check');
};

export const shown = async (
  tx: Tx,
  order: typeof guestOrders.$inferSelect,
  language?: Language,
) => {
  const table = found(
    (
      await tx
        .select({ name: outletTables.name, currency: properties.currency })
        .from(outletTables)
        .innerJoin(properties, eq(properties.id, order.propertyId))
        .where(eq(outletTables.id, order.tableId))
    )[0],
    'outlet_table',
  );

  const status = order.checkId
    ? await kitchenOf(tx, order.checkId)
    : minutesLeft(order) < 1
      ? ('expired' as const)
      : ('pending' as const);

  return {
    ...order,
    lines: await linesIn(tx, order.lines, language),
    status,
    tableName: table.name,
    currency: table.currency,
    expiresAt: order.expiresAt.toISOString(),
  };
};

/**
 * The order's dishes by the names staff translated into `language`. The order itself keeps the
 * names they were ordered under, which the kitchen knows them by.
 */
const linesIn = async (
  tx: Tx,
  lines: GuestOrderLine[],
  language: Language | undefined,
): Promise<GuestOrderLine[]> => {
  if (!language || lines.length === 0) return lines;

  const dishes = await tx
    .select({ id: outletItems.id, translations: outletItems.translations })
    .from(outletItems)
    .where(inArray(outletItems.id, [...new Set(lines.map((line) => line.itemId))]));

  const textsOf = new Map(dishes.map((dish) => [dish.id, dish.translations]));

  return lines.map((line) => ({
    ...line,
    name: inLanguage({ name: line.name, translations: textsOf.get(line.itemId) ?? {} }, language)
      .name,
  }));
};

/** What the order's folio is asked to take: the order's total, while it waits for it. */
export const dueFor = async (
  tx: Tx,
  member: PluginMember,
  order: typeof guestOrders.$inferSelect,
) => {
  if (order.status !== 'pending') {
    throw fail('WRONG_STATUS', 'This order is paid', { status: order.status });
  }

  const left = minutesLeft(order);

  if (left < 1) {
    throw fail('WRONG_STATUS', 'This order expired: order again', { status: 'expired' });
  }

  await assertMethodOn(tx, order.propertyId, 'invoice');

  const folio = await lockFolio(tx, order.folioId);

  return {
    folio,
    amount: order.total,
    expiresInMinutes: Math.min(left, PAY_MINUTES),
    invoiceId: await recentInvoiceOf(tx, folio.id, order.total),
    dedupeKey: await invoiceKey(tx, folio, order.total),
    choice: await paymentChoiceOf(tx, folio.propertyId),
  };
};

export const BasketInput = z.object({
  tableId: Id,
  lines: z
    .array(
      z.object({
        dishId: Id,
        quantity: z.int().min(1).max(50),
        note: z.string().trim().max(200).default(''),
      }),
    )
    .min(1)
    .max(50),
});

export const OrderInput = BasketInput.extend({
  note: z.string().trim().max(500).default(''),
  idempotencyKey: IdempotencyKey,
  expectedTotal: z.int().nonnegative().optional(),
});

/** Wait for any placement with this key to commit before looking up the saved order. */
export const lockedOrderForKey = async (tx: Tx, orgId: string, key: string) => {
  await lockKey(tx, orgId, key);
  const [order] = await tx.select().from(guestOrders).where(eq(guestOrders.idempotencyKey, key));

  return order;
};

/** The same basket the order will save, before creating a folio or taking a payment. */
export const quoteOrder = async (
  tx: Tx,
  member: PluginMember,
  current: Site,
  input: z.infer<typeof BasketInput>,
) => {
  const table = await tableOf(tx, current, input.tableId);
  const dishes = await dishesOf(tx, table.outletId);

  const requested = input.lines.map((line) => {
    const dish = found(
      dishes.find((each) => each.id === line.dishId),
      'outlet_item',
    );

    return {
      itemId: dish.id,
      productId: dish.productId,
      categoryId: dish.categoryId,
      name: dish.name,
      quantity: line.quantity,
      unitPrice: dish.price,
      note: line.note,
    };
  });

  const now = new Date();
  const pricing = await loadPricing(tx, table.propertyId, 'restaurant');
  const rules = await rulesFor(tx, await loadProperty(tx, table.propertyId));

  const lines = priceBasket(pricing, requested, now, now).map(
    ({ categoryId: _category, ...line }) => {
      const { taxAmount, amount } = priced(rules, line.quantity, line.unitPrice);

      return { ...line, charge: { taxAmount, amount } };
    },
  );

  return { table, lines, total: lines.reduce((sum, line) => sum + line.charge.amount, 0) };
};

/**
 * The order as priced from the menu now, on a walk-in folio of its own, saved as `id`. Unpaid,
 * it holds its goods for the guest until it lapses.
 */
export const placeOrder = async (
  tx: Tx,
  member: PluginMember,
  current: Site,
  input: z.infer<typeof OrderInput>,
  id: string,
) => {
  const key = input.idempotencyKey;

  const again = await lockedOrderForKey(tx, member.orgId, key);

  if (again) {
    if (again.tableId !== input.tableId || again.propertyId !== current.propertyId) {
      throw fail('TAKEN', 'That order key was used at another table', { field: 'idempotencyKey' });
    }

    return again;
  }

  const { table, lines, total } = await quoteOrder(tx, member, current, input);
  confirmDue(total, input.expectedTotal);

  // A complimentary order goes straight to the kitchen without a payment method.
  if (total > 0) await assertMethodOn(tx, table.propertyId, 'invoice');

  const folio = await openFolio(
    tx,
    member,
    { propertyId: table.propertyId, currency: table.currency },
    null,
  );

  const [saved] = await tx
    .insert(guestOrders)
    .values({
      id,
      orgId: member.orgId,
      propertyId: table.propertyId,
      outletId: table.outletId,
      tableId: table.id,
      folioId: folio.id,
      lines,
      total,
      note: input.note,
      idempotencyKey: key,
      expiresAt: new Date(Date.now() + PAY_MINUTES * 60_000),
      ...(await placeAt(tx, table.outletId, {
        goods: await anyGoods(
          tx,
          lines.map((line) => line.itemId),
        ),
      })),
    })
    .returning();

  const order = found(saved, 'check');

  if (total === 0) return fulfilOrder(tx, member, order);

  // A minute after it lapses, the goods it held go back.
  await touchDoc(tx, guestOrderDoc(order.id), new Date(order.expiresAt.getTime() + 60_000));

  return order;
};
