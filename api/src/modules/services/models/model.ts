import { and, eq, getTableColumns, inArray, type SQL } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { properties } from '#/db/schema/property.ts';
import { outlets } from '#/db/schema/restaurant.ts';
import { OPEN_ORDER_STATUSES, serviceOrders, services } from '#/db/schema/services.ts';
import { fail, found } from '#/lib/errors.ts';
import { TimeOfDay } from '#/lib/validation.ts';
import { DescribedTranslations } from '#/lib/translations.ts';
import { summary } from '#/manifest/summaries.ts';

const { orgId, syncedAt, ...columns } = getTableColumns(services);

const {
  orgId: _orderOrg,
  idempotencyKey: _orderKey,
  ...orderColumns
} = getTableColumns(serviceOrders);

export { orderColumns };

/** How long an order takes: a day at most. */
export const DurationMinutes = z.int().positive().max(1440).nullable().optional();

export const WeeklyHours = z
  .array(z.object({ opensAt: TimeOfDay.nullable(), closesAt: TimeOfDay.nullable() }).nullable())
  .length(7);

/** A menu line with its property: its name, and its currency, which the price is in. */
export const Service = createSelectSchema(services, {
  weeklyHours: WeeklyHours.nullable(),
  translations: DescribedTranslations,
})
  .omit({ orgId: true, syncedAt: true })
  .extend({
    currency: z.string(),
    propertyName: z.string(),
    timezone: z.string(),
    kitchenOutletName: z.string().nullable(),
  });

export const selectServices = (tx: Tx) =>
  tx
    .select({
      ...columns,
      currency: properties.currency,
      propertyName: properties.name,
      timezone: properties.timezone,
      kitchenOutletName: outlets.name,
    })
    .from(services)
    .innerJoin(properties, eq(properties.id, services.propertyId))
    .leftJoin(outlets, eq(outlets.id, services.kitchenOutletId));

export const loadService = async (tx: Tx, id: string) =>
  found((await selectServices(tx).where(eq(services.id, id)))[0], 'service');

export type OrderRow = Omit<typeof serviceOrders.$inferSelect, 'orgId' | 'idempotencyKey'>;

export const ServiceOrder = createSelectSchema(serviceOrders).omit({
  orgId: true,
  idempotencyKey: true,
});

/** A guest locks only their stay's order and a cook only their outlet's. */
export const lockOrder = async (tx: Tx, id: string, scope?: SQL) =>
  found(
    (
      await tx
        .select(orderColumns)
        .from(serviceOrders)
        .where(and(eq(serviceOrders.id, id), scope))
        .for('update')
    )[0],
    'service_order',
  );

export const saveOrder = async (
  tx: Tx,
  id: string,
  fields: Partial<typeof serviceOrders.$inferInsert>,
) =>
  found(
    (
      await tx
        .update(serviceOrders)
        .set(fields)
        .where(eq(serviceOrders.id, id))
        .returning(orderColumns)
    )[0],
    'service_order',
  );

/** How an order reads in notices and refusals: `Massage ×2`. */
export const labelOf = (order: Pick<OrderRow, 'name' | 'quantity'>) =>
  `${order.name} ×${order.quantity}`;

/** How an order reads on core's timeline: `Massage ×2`. */
export const summaryOf = (order: Pick<OrderRow, 'name' | 'quantity'>) =>
  summary('{{service}} ×{{quantity}}', { service: order.name, quantity: order.quantity });

export const assertIn = (order: OrderRow, statuses: readonly OrderRow['status'][]) => {
  if (!statuses.includes(order.status)) {
    throw fail('WRONG_STATUS', `${labelOf(order)} is ${order.status}`, { status: order.status });
  }
};

export const acceptOrder = (tx: Tx, order: OrderRow, userId: string) => {
  assertIn(order, ['requested']);

  return saveOrder(tx, order.id, {
    status: 'accepted',
    acceptedAt: new Date(),
    assigneeId: userId,
  });
};

export const openOrderStatus = () => inArray(serviceOrders.status, OPEN_ORDER_STATUSES);

export const openOrders = (tx: Tx, reservationId: string) =>
  tx.$count(serviceOrders, and(eq(serviceOrders.reservationId, reservationId), openOrderStatus()));

export const reservationsWithOpenOrders = async (tx: Tx, reservationIds: string[]) => {
  if (!reservationIds.length) return new Set<string>();

  const rows = await tx
    .selectDistinct({ id: serviceOrders.reservationId })
    .from(serviceOrders)
    .where(and(inArray(serviceOrders.reservationId, reservationIds), openOrderStatus()));

  return new Set(rows.map(({ id }) => id));
};

/** A stay ends with its orders settled: one left open could not be charged to a closed folio. */
export const assertNoOpenOrders = async (tx: Tx, reservation: { id: string; number: string }) => {
  const count = await openOrders(tx, reservation.id);

  if (count) {
    throw fail(
      'ORDERS_OPEN',
      `Reservation ${reservation.number} has ${count} service orders that are not done or cancelled`,
      { count },
    );
  }
};
