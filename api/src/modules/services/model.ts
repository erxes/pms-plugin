import { and, eq, getTableColumns, inArray } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { properties } from '#/db/schema/property.ts';
import { serviceOrders, services } from '#/db/schema/services.ts';
import { fail, found } from '#/errors.ts';

const { orgId, syncedAt, ...columns } = getTableColumns(services);
const { orgId: _orderOrg, ...orderFields } = getTableColumns(serviceOrders);

/** A menu line with its property: its name, and its currency, which the price is in. */
export const Service = createSelectSchema(services)
  .omit({ orgId: true, syncedAt: true })
  .extend({ currency: z.string(), propertyName: z.string() });

export const selectServices = (tx: Tx) =>
  tx
    .select({ ...columns, currency: properties.currency, propertyName: properties.name })
    .from(services)
    .innerJoin(properties, eq(properties.id, services.propertyId));

export const loadService = async (tx: Tx, id: string) =>
  found((await selectServices(tx).where(eq(services.id, id)))[0], 'service');

export const orderColumns = orderFields;

export type OrderRow = Omit<typeof serviceOrders.$inferSelect, 'orgId'>;

export const ServiceOrder = createSelectSchema(serviceOrders).omit({ orgId: true });

export const lockOrder = async (tx: Tx, id: string) =>
  found(
    (
      await tx.select(orderFields).from(serviceOrders).where(eq(serviceOrders.id, id)).for('update')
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
        .returning(orderFields)
    )[0],
    'service_order',
  );

/** How an order reads in summaries and refusals: `Massage ×2`. */
export const labelOf = (order: Pick<OrderRow, 'name' | 'quantity'>) =>
  `${order.name} ×${order.quantity}`;

export const assertIn = (order: OrderRow, statuses: OrderRow['status'][]) => {
  if (!statuses.includes(order.status)) {
    throw fail('WRONG_STATUS', `${labelOf(order)} is ${order.status}`, { status: order.status });
  }
};

/** A stay ends with its orders settled: one left open could not be charged to a closed folio. */
export const assertNoOpenOrders = async (tx: Tx, reservation: { id: string; number: string }) => {
  const count = await tx.$count(
    serviceOrders,
    and(
      eq(serviceOrders.reservationId, reservation.id),
      inArray(serviceOrders.status, ['requested', 'accepted']),
    ),
  );

  if (count) {
    throw fail(
      'ORDERS_OPEN',
      `Reservation ${reservation.number} has ${count} service orders that are not done or cancelled`,
      { count },
    );
  }
};
