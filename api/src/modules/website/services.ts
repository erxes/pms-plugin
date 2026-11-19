import { and, asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { SERVICE_ORDER_STATUSES, serviceOrders, services } from '#/db/schema/services.ts';
import { loadProperty, rulesFor } from '../properties/properties.ts';
import {
  assertIn,
  lockOrder,
  orderColumns,
  type OrderRow,
  Service,
  selectServices,
} from '../services/model.ts';
import { cancelOrder, OrderFields, placeOrder } from '../services/place.ts';
import { Id, IdempotencyKey, Short } from '../shared.ts';
import { fail } from '#/errors.ts';
import { ByNumber, ownReservation } from './own.ts';
import { guest } from './site.ts';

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

const MenuLine = Service.pick({
  id: true,
  name: true,
  description: true,
  price: true,
  opensAt: true,
  closesAt: true,
  timezone: true,
  durationMinutes: true,
}).extend({
  ...Pricing.shape,
});

const GuestOrder = z.object({
  id: z.string(),
  service: z.string(),
  quantity: z.int(),
  unitPrice: z.int(),
  ...Pricing.shape,
  wantedAt: z.iso.datetime().nullable(),
  durationMinutes: z.int().nullable(),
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
  durationMinutes: order.durationMinutes,
  note: order.note,
  status: order.status,
  createdAt: order.createdAt.toISOString(),
});

/** Ordering is for the properties the hotel's website serves; a stay elsewhere asks the desk. */
const served = (propertyIds: string[], reservation: { propertyId: string }) => {
  if (propertyIds.length && !propertyIds.includes(reservation.propertyId)) {
    throw fail('BOOKING_OFF', 'This hotel takes no online orders for this property');
  }
};

const menu = guest()
  .route({ method: 'GET', path: '/reservations/{number}/services', tags: ['Customer'] })
  .input(ByNumber)
  .output(z.array(MenuLine))
  .handler(async ({ input, context: { tx, customer, propertyIds } }) => {
    const reservation = await ownReservation(tx, customer, input.number, false);

    served(propertyIds, reservation);

    const pricing = await pricingOf(tx, reservation, customer.orgId);

    const lines = await selectServices(tx)
      .where(and(eq(services.propertyId, reservation.propertyId), eq(services.active, true)))
      .orderBy(asc(services.name), asc(services.id));

    return lines.map(
      ({ id, name, description, price, opensAt, closesAt, durationMinutes, timezone }) => ({
        id,
        name,
        description,
        price,
        opensAt,
        timezone,
        closesAt,
        durationMinutes,
        ...pricing,
      }),
    );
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
  // A guest asks for the menu's own duration: only the desk overrides it.
  .input(
    ByNumber.extend(OrderFields.omit({ durationMinutes: true }).shape).extend({
      idempotencyKey: IdempotencyKey,
    }),
  )
  .output(GuestOrder)
  .handler(
    async ({ input: { number, ...request }, context: { tx, customer, member, propertyIds } }) => {
      const reservation = await ownReservation(tx, customer, number);

      served(propertyIds, reservation);

      const placed = await placeOrder(tx, member, {
        ...request,
        reservationId: reservation.id,
        channel: 'guest',
      });

      return shown(placed, await pricingOf(tx, reservation, customer.orgId));
    },
  );

/** A guest takes back an order staff have not taken on yet; after that, they ask the hotel. */
const cancelOne = guest()
  .route({ method: 'POST', path: '/reservations/{number}/orders/{id}/cancel', tags: ['Customer'] })
  .input(ByNumber.extend({ id: Id, reason: Short.default('') }))
  .output(GuestOrder)
  .handler(async ({ input, context: { tx, customer, member } }) => {
    const reservation = await ownReservation(tx, customer, input.number);

    const mine = await lockOrder(tx, input.id, reservation.id);

    assertIn(mine, ['requested']);

    return shown(
      await cancelOrder(tx, member, mine, input.reason, 'guest'),
      await pricingOf(tx, reservation, customer.orgId),
    );
  });

/** A guest's services during a stay, under `/customer/reservations/{number}`. */
export const guestServiceRoutes = { services: menu, orders, order, cancelOrder: cancelOne };
