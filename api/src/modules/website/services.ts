import { and, asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { SERVICE_ORDER_STATUSES, serviceOrders, services } from '#/db/schema/services.ts';
import { loadProperty, rulesFor } from '../properties/properties.ts';
import { assertIn, orderColumns, type OrderRow, selectServices } from '../services/model.ts';
import { cancelOrder, OrderFields, placeOrder } from '../services/place.ts';
import { Id, Short } from '../shared.ts';
import { ByNumber, ownReservation } from './own.ts';
import { guest } from './site.ts';
import { found } from '#/errors.ts';

/** How to read a price: its currency, and whether the property's tax is in it or comes on top. */
const Pricing = z.object({
  currency: z.string(),
  taxPercent: z.number(),
  taxIncluded: z.boolean(),
});

type Pricing = z.infer<typeof Pricing>;

const pricingOf = async (
  tx: Tx,
  reservation: { propertyId: string; currency: string },
  orgId: string,
): Promise<Pricing> => {
  const { taxPercent, taxIncluded } = await rulesFor(
    tx,
    { orgId },
    await loadProperty(tx, reservation.propertyId),
  );

  return { currency: reservation.currency, taxPercent, taxIncluded };
};

const MenuLine = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  price: z.int(),
  ...Pricing.shape,
});

const GuestOrder = z.object({
  id: z.string(),
  service: z.string(),
  quantity: z.int(),
  unitPrice: z.int(),
  ...Pricing.shape,
  wantedAt: z.iso.datetime().nullable(),
  note: z.string(),
  status: z.enum(SERVICE_ORDER_STATUSES),
  createdAt: z.iso.datetime(),
});

const shown = (order: OrderRow, pricing: Pricing): z.infer<typeof GuestOrder> => ({
  id: order.id,
  service: order.name,
  quantity: order.quantity,
  unitPrice: order.unitPrice,
  ...pricing,
  wantedAt: order.wantedAt?.toISOString() ?? null,
  note: order.note,
  status: order.status,
  createdAt: order.createdAt.toISOString(),
});

const menu = guest()
  .route({ method: 'GET', path: '/reservations/{number}/services', tags: ['Customer'] })
  .input(ByNumber)
  .output(z.array(MenuLine))
  .handler(async ({ input, context: { tx, customer } }) => {
    const reservation = await ownReservation(tx, customer, input.number, false);
    const pricing = await pricingOf(tx, reservation, customer.orgId);

    const lines = await selectServices(tx)
      .where(and(eq(services.propertyId, reservation.propertyId), eq(services.active, true)))
      .orderBy(asc(services.name), asc(services.id));

    return lines.map(({ id, name, description, price }) => ({
      id,
      name,
      description,
      price,
      ...pricing,
    }));
  });

const orders = guest()
  .route({ method: 'GET', path: '/reservations/{number}/orders', tags: ['Customer'] })
  .input(ByNumber)
  .output(z.array(GuestOrder))
  .handler(async ({ input, context: { tx, customer } }) => {
    const reservation = await ownReservation(tx, customer, input.number, false);
    const pricing = await pricingOf(tx, reservation, customer.orgId);

    const rows = await tx
      .select(orderColumns)
      .from(serviceOrders)
      .where(eq(serviceOrders.reservationId, reservation.id))
      .orderBy(desc(serviceOrders.createdAt), desc(serviceOrders.id))
      .limit(100);

    return rows.map((row) => shown(row, pricing));
  });

const order = guest()
  .route({ method: 'POST', path: '/reservations/{number}/orders', tags: ['Customer'] })
  .input(ByNumber.extend(OrderFields.shape))
  .output(GuestOrder)
  .handler(async ({ input: { number, ...request }, context: { tx, customer, member } }) => {
    const reservation = await ownReservation(tx, customer, number);

    const placed = await placeOrder(tx, member, {
      ...request,
      reservationId: reservation.id,
      channel: 'guest',
    });

    return shown(placed, await pricingOf(tx, reservation, customer.orgId));
  });

/** A guest takes back an order staff have not taken on yet; after that, they ask the hotel. */
const cancelOne = guest()
  .route({ method: 'POST', path: '/reservations/{number}/orders/{id}/cancel', tags: ['Customer'] })
  .input(ByNumber.extend({ id: Id, reason: Short.default('') }))
  .output(GuestOrder)
  .handler(async ({ input, context: { tx, customer, member } }) => {
    const reservation = await ownReservation(tx, customer, input.number);

    const [row] = await tx
      .select(orderColumns)
      .from(serviceOrders)
      .where(and(eq(serviceOrders.id, input.id), eq(serviceOrders.reservationId, reservation.id)))
      .for('update');

    const mine = found(row, 'service_order');

    assertIn(mine, ['requested']);

    return shown(
      await cancelOrder(tx, member, mine, input.reason),
      await pricingOf(tx, reservation, customer.orgId),
    );
  });

/** A guest's services during a stay, under `/customer/reservations/{number}`. */
export const guestServiceRoutes = { services: menu, orders, order, cancelOrder: cancelOne };
