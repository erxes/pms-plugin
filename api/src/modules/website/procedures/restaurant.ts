import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { withOrg } from '#/db/client.ts';
import { anyGoods, guestOrderDoc } from '#/modules/restaurant/services/stock.ts';
import { takeFirst } from '#/modules/stock/take.ts';
import { DIETARY_TAGS } from '#/db/schema/restaurant.ts';
import { inLanguage, InLanguage, languageOf } from '#/lib/translations.ts';
import { Id, IdempotencyKey } from '#/lib/validation.ts';
import { priceMenu } from '#/modules/restaurant/services/menuPrices.ts';
import { site, siteCallsCore } from '../middleware/site.ts';
import { Payment, payDue } from './reservations.ts';
import {
  BasketInput,
  dishesOf,
  dueFor,
  lockedOrderForKey,
  OrderInput,
  orderOf,
  placeOrder,
  quoteOrder,
  shown,
  tableOf,
} from '../services/tableOrders.ts';

const PublicDish = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  categoryId: z.string().nullable(),
  imageId: z.string().nullable(),
  price: z.int(),
  prepMinutes: z.int().nullable(),
  dietary: z.array(z.enum(DIETARY_TAGS)),
});

const PublicTable = z.object({
  id: z.string(),
  name: z.string(),
  hallName: z.string(),
  outletName: z.string(),
  currency: z.string(),
  dishes: z.array(PublicDish),
});

/** How far an order has got: waiting for payment or lapsed, then in the kitchen and served. */
const PublicOrder = z.object({
  id: z.string(),
  status: z.enum(['pending', 'expired', 'preparing', 'ready', 'served']),
  tableName: z.string(),
  lines: z.array(
    z.object({ name: z.string(), quantity: z.int(), unitPrice: z.int(), note: z.string() }),
  ),
  total: z.int(),
  currency: z.string(),
  expiresAt: z.iso.datetime(),
});

const menu = site('restaurant')
  .route({
    method: 'GET',
    path: '/tables/{tableId}',
    tags: ['Restaurant'],
    summary: "Get a table's restaurant menu for ordering from its QR code",
  })
  .input(InLanguage.extend({ tableId: Id }))
  .output(PublicTable)
  .handler(async ({ input, context: { tx, site: current } }) => {
    const language = languageOf(input.lang);

    const { hallTranslations, outletTranslations, ...table } = await tableOf(
      tx,
      current,
      input.tableId,
    );

    const dishes = await dishesOf(tx, table.outletId);

    const named = (name: string, translations: typeof hallTranslations) =>
      inLanguage({ name, translations }, language).name;

    return {
      ...table,
      hallName: named(table.hallName, hallTranslations),
      outletName: named(table.outletName, outletTranslations),
      dishes: (await priceMenu(tx, current.propertyId, dishes)).map((dish) =>
        inLanguage(dish, language),
      ),
    };
  });

const quote = site('restaurant')
  .route({
    method: 'POST',
    path: '/tables/{tableId}/quote',
    tags: ['Restaurant'],
    summary: 'Price a basket of dishes for a table before ordering',
  })
  .input(BasketInput)
  .output(PublicOrder.pick({ lines: true, total: true, currency: true }))
  .handler(async ({ input, context: { tx, member, site: current } }) => {
    const { table, lines, total } = await quoteOrder(tx, member, current, input);

    return { lines, total, currency: table.currency };
  });

/**
 * A guest orders from their table: the dishes, priced from the menu now with the property's tax,
 * and an invoice to pay them by. Staff and the kitchen see the order once it is paid.
 */
const order = siteCallsCore('restaurant')
  .route({
    method: 'POST',
    path: '/tables/{tableId}/orders',
    tags: ['Restaurant'],
    summary: 'Order dishes for a table and get the invoice to pay them',
  })
  .input(OrderInput)
  .output(PublicOrder.extend({ payment: Payment.nullable() }))
  .handler(async ({ input, context: { site: current, member } }) => {
    const id = randomUUID();

    // Its goods are held for the guest first: one the outlet has too few of is NO_STOCK.
    const placed = await takeFirst(member.orgId, guestOrderDoc(id), {
      at: 'online',
      goods: (tx) =>
        anyGoods(
          tx,
          input.lines.map((line) => line.dishId),
        ),
      change: (tx) => placeOrder(tx, member, current, input, id),
    });

    const now = await withOrg(member.orgId, (tx) => shown(tx, placed));

    const payment =
      now.status === 'pending' ? await payDue(member, (tx) => dueFor(tx, member, placed)) : null;

    return { ...now, payment };
  });

const recover = site('restaurant')
  .route({
    method: 'POST',
    path: '/tables/{tableId}/orders/recover',
    tags: ['Restaurant'],
    summary: 'Find the order a table placed with an idempotency key, after a lost reply',
  })
  .input(InLanguage.extend({ tableId: Id, idempotencyKey: IdempotencyKey }))
  .output(PublicOrder.nullable())
  .handler(async ({ input, context: { tx, site: current } }) => {
    const placed = await lockedOrderForKey(tx, current.orgId, input.idempotencyKey);

    if (!placed || placed.propertyId !== current.propertyId || placed.tableId !== input.tableId) {
      return null;
    }

    return shown(tx, placed, languageOf(input.lang));
  });

const get = site('restaurant')
  .route({
    method: 'GET',
    path: '/orders/{id}',
    tags: ['Restaurant'],
    summary: 'Get a restaurant order and whether it is paid',
  })
  .input(InLanguage.extend({ id: Id }))
  .output(PublicOrder)
  .handler(async ({ input, context: { tx, site: current } }) =>
    shown(tx, await orderOf(tx, current, input.id), languageOf(input.lang)),
  );

/**
 * An invoice for an order still unpaid: the pending one, or a new one once that lapsed. An order
 * past its fifteen minutes is not paid any more: the guest orders again.
 */
const pay = siteCallsCore('restaurant')
  .route({
    method: 'POST',
    path: '/orders/{id}/pay',
    tags: ['Restaurant'],
    summary: 'Get a payment invoice for an unpaid restaurant order',
  })
  .input(z.object({ id: Id }))
  .output(Payment)
  .handler(({ input, context: { site: current, member } }) =>
    payDue(member, async (tx) => dueFor(tx, member, await orderOf(tx, current, input.id))),
  );

export const websiteRestaurant = {
  tables: { get: menu, quote, order, recover },
  orders: { get, pay },
};
