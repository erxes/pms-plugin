import type { Product } from '@erxes/core-contract';
import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { folioItems } from '#/db/schema/folios.ts';
import { callsCore, writes } from '#/orpc.ts';
import { loadProperty, rulesFor } from '../properties/properties.ts';
import { taxOn } from '../rates/quote.ts';
import { Day, Id, Money, Short } from '../shared.ts';
import { getProduct, markUsed } from '../sync/core-products.ts';
import {
  assertOpen,
  balanceChanged,
  FolioItem,
  type FolioRow,
  itemColumns,
  lockFolio,
  postItems,
  SYSTEM_SOURCES,
  voidItems,
} from './model.ts';
import { fail, found } from '#/errors.ts';

const Quantity = z
  .number()
  .positive()
  .max(1_000_000)
  .refine((value) => Number.isInteger(Math.round(value * 1000)), 'at most 3 decimals');

const audit = (
  tx: Tx,
  member: PluginMember,
  entry: { folio: FolioRow; action: `pms.folio.${string}`; changes: Record<string, unknown> },
) =>
  recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: entry.action,
    targetType: 'folio',
    targetId: entry.folio.id,
    targetLabel: entry.folio.number,
    changes: entry.changes,
  });

const changed = (tx: Tx, member: PluginMember, folio: FolioRow, reason: string) =>
  balanceChanged(tx, folio, { orgId: member.orgId, reason, actorUserId: member.userId });

const ChargeInput = z.object({
  folioId: Id,
  kind: z.enum(['service', 'fee']).default('service'),
  productId: Id.nullable().default(null),
  description: Short.min(1).optional(),
  unitPrice: Money.optional(),
  quantity: Quantity.default(1),
  serviceDate: Day.optional(),
  sourceType: Short.min(1)
    .refine(
      (source) => !Object.values(SYSTEM_SOURCES).some((system) => system === source),
      'is one the system posts with',
    )
    .nullable()
    .default(null),
  sourceId: Short.min(1).nullable().default(null),
});

type ChargeInput = z.infer<typeof ChargeInput>;

const catalogPrice = (folio: FolioRow, product: Product) => {
  if (product.currency && product.currency !== folio.currency) {
    throw fail(
      'CURRENCY_MISMATCH',
      `Enter a price in ${folio.currency}: ${product.name} is in ${product.currency}`,
      { currency: folio.currency },
    );
  }

  return product.price;
};

const lineOf = (input: ChargeInput, product: Product | null) => {
  const { unitPrice, description = product?.name, ...line } = input;

  if (line.kind === 'service' && !product && !(line.sourceType && line.sourceId)) {
    throw fail('PRODUCT_REQUIRED', 'Pick the product this charge is for');
  }

  if (!description) throw fail('DESCRIPTION_REQUIRED', 'Describe the charge');

  if (unitPrice !== undefined) return { ...line, description, priceIn: () => unitPrice };

  if (!product) throw fail('PRICE_REQUIRED', 'Enter a price');

  return { ...line, description, priceIn: (folio: FolioRow) => catalogPrice(folio, product) };
};

const post = async (tx: Tx, member: PluginMember, line: ReturnType<typeof lineOf>) => {
  const { folioId, quantity, priceIn, ...charge } = line;
  const folio = await lockFolio(tx, folioId);

  if (charge.sourceType && charge.sourceId) {
    const [posted] = await tx
      .select(itemColumns)
      .from(folioItems)
      .where(
        and(eq(folioItems.sourceType, charge.sourceType), eq(folioItems.sourceId, charge.sourceId)),
      );

    if (posted) return posted;
  }

  const rules = await rulesFor(tx, member, await loadProperty(tx, folio.propertyId));
  const unitPrice = priceIn(folio);
  const net = Math.round(quantity * unitPrice);
  const tax = taxOn(net, rules.taxPercent, rules.taxIncluded);

  const [item] = await postItems(tx, member, folio, [
    {
      ...charge,
      quantity,
      unitPrice,
      serviceDate: charge.serviceDate ?? rules.today,
      taxAmount: tax,
      amount: rules.taxIncluded ? net : net + tax,
    },
  ]);

  await changed(tx, member, folio, `${charge.description} added`);

  return found(item, 'charge');
};

const addCharge = callsCore(PERMISSIONS.folioCharge)
  .input(ChargeInput)
  .output(FolioItem)
  .handler(async ({ input, context: { member } }) => {
    const product = input.productId ? await getProduct(member.orgId, input.productId) : null;
    const line = lineOf(input, product);
    const item = await withOrg(member.orgId, (tx) => post(tx, member, line));

    if (product) await markUsed(member.orgId, product);

    return item;
  });

const adjust = writes(PERMISSIONS.folioAdjust)
  .input(
    z.object({
      folioId: Id,
      kind: z.enum(['adjustment', 'discount']).default('adjustment'),
      description: Short.min(1),
      amount: z
        .int()
        .min(-1_000_000_000_00)
        .max(1_000_000_000_00)
        .refine((value) => value !== 0, 'not zero'),
    }),
  )
  .output(FolioItem)
  .handler(async ({ input, context: { tx, member } }) => {
    const folio = await lockFolio(tx, input.folioId);
    const { today } = await rulesFor(tx, member, await loadProperty(tx, folio.propertyId));
    const amount = input.kind === 'discount' ? -Math.abs(input.amount) : input.amount;

    const [item] = await postItems(tx, member, folio, [
      {
        kind: input.kind,
        description: input.description,
        serviceDate: today,
        unitPrice: amount,
        amount,
      },
    ]);

    await changed(tx, member, folio, `${input.description} (${input.kind})`);
    await audit(tx, member, {
      folio,
      action: 'pms.folio.adjusted',
      changes: { kind: input.kind, description: input.description, amount },
    });

    return found(item, 'charge');
  });

const loadItem = async (tx: Tx, id: string) =>
  found((await tx.select(itemColumns).from(folioItems).where(eq(folioItems.id, id)))[0], 'charge');

const voidItem = writes(PERMISSIONS.folioAdjust)
  .input(z.object({ itemId: Id, reason: Short.min(1) }))
  .output(FolioItem)
  .handler(async ({ input, context: { tx, member } }) => {
    const item = await loadItem(tx, input.itemId);
    const folio = await lockFolio(tx, item.folioId);

    assertOpen(folio);

    if (item.voidedAt) return item;

    const [voided] = await voidItems(tx, member, { itemIds: [item.id], reason: input.reason });

    await changed(tx, member, folio, `${item.description} voided`);
    await audit(tx, member, {
      folio,
      action: 'pms.folio.item_voided',
      changes: { itemId: item.id, amount: item.amount, reason: input.reason },
    });

    return found(voided, 'charge');
  });

const transfer = writes(PERMISSIONS.folioAdjust)
  .input(z.object({ itemId: Id, toFolioId: Id }))
  .output(FolioItem)
  .handler(async ({ input, context: { tx, member } }) => {
    const item = await loadItem(tx, input.itemId);
    const [first, second] = [item.folioId, input.toFolioId].toSorted();
    const locked = [await lockFolio(tx, first ?? ''), await lockFolio(tx, second ?? '')];

    const from = found(
      locked.find((folio) => folio.id === item.folioId),
      'folio',
    );

    const to = found(
      locked.find((folio) => folio.id === input.toFolioId),
      'folio',
    );

    assertOpen(from);
    assertOpen(to);

    if (from.id === to.id || item.voidedAt)
      throw fail('NOT_MOVABLE', 'This charge cannot be moved there');

    if (from.currency !== to.currency)
      throw fail('CURRENCIES_DIFFER', 'The folios are in different currencies');

    const [moved] = await tx
      .update(folioItems)
      .set({ folioId: to.id })
      .where(eq(folioItems.id, item.id))
      .returning(itemColumns);

    await changed(tx, member, from, `${item.description} moved to ${to.number}`);
    await changed(tx, member, to, `${item.description} moved from ${from.number}`);
    await audit(tx, member, {
      folio: from,
      action: 'pms.folio.item_transferred',
      changes: { itemId: item.id, amount: item.amount, toFolioId: to.id },
    });

    return found(moved, 'charge');
  });

export const chargeProcedures = { addCharge, adjust, voidItem, transfer };
