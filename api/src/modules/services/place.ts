import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { rooms } from '#/db/schema/property.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { serviceOrders, services } from '#/db/schema/services.ts';
import { lockReservation } from '../reservations/model.ts';
import { Id, Text } from '../shared.ts';
import {
  DurationMinutes,
  labelOf,
  orderColumns,
  type OrderRow,
  saveOrder,
  selectServices,
} from './model.ts';
import { fail, found } from '#/errors.ts';

/** What the desk or a guest asks for; the guest's routes name the stay by its number. */
export const OrderFields = z.object({
  serviceId: Id,
  quantity: z.int().min(1).max(99).default(1),
  wantedAt: z.coerce.date().nullable().default(null),
  durationMinutes: DurationMinutes,
  note: Text.default(''),
});

interface OrderRequest extends z.infer<typeof OrderFields> {
  reservationId: string;
  channel: OrderRow['channel'];
}

/**
 * What every event about an order shares: it shows on the order's timeline and on its guest's,
 * and names the order and the stay it is for.
 */
export const eventOf = async (tx: Tx, member: PluginMember, order: OrderRow) => {
  const [stay] = await tx
    .select({
      number: reservations.number,
      customerId: reservations.customerId,
      currency: reservations.currency,
      roomNumber: rooms.number,
    })
    .from(reservations)
    .leftJoin(rooms, eq(rooms.id, reservations.roomId))
    .where(eq(reservations.id, order.reservationId));

  const { number, customerId, currency, roomNumber } = found(stay, 'reservation');

  return {
    orgId: member.orgId,
    entityType: 'service_order' as const,
    entityId: order.id,
    customerId,
    actorUserId: member.userId,
    facts: {
      serviceOrderId: order.id,
      serviceId: order.serviceId,
      name: order.name,
      quantity: order.quantity,
      unitPrice: order.unitPrice,
      currency,
      propertyId: order.propertyId,
      reservationId: order.reservationId,
      number,
      roomNumber,
      channel: order.channel,
    },
  };
};

/**
 * Orders a service for a guest in the house, at its menu price then. The reservation's lock
 * keeps a check-out from passing the order.
 */
export const placeOrder = async (tx: Tx, member: PluginMember, request: OrderRequest) => {
  const reservation = await lockReservation(tx, request.reservationId);

  if (reservation.status !== 'checked_in') {
    throw fail('NOT_IN_HOUSE', `Reservation ${reservation.number} is not checked in`);
  }

  const [line] = await selectServices(tx).where(
    and(
      eq(services.id, request.serviceId),
      eq(services.propertyId, reservation.propertyId),
      eq(services.active, true),
    ),
  );

  const service = found(line, 'service');

  if (service.currency !== reservation.currency) {
    throw fail(
      'CURRENCY_MISMATCH',
      `${service.name} is priced in ${service.currency}, the stay in ${reservation.currency}`,
      { currency: reservation.currency },
    );
  }

  const [saved] = await tx
    .insert(serviceOrders)
    .values({
      orgId: member.orgId,
      propertyId: reservation.propertyId,
      reservationId: reservation.id,
      serviceId: service.id,
      name: service.name,
      quantity: request.quantity,
      unitPrice: service.price,
      wantedAt: request.wantedAt,
      durationMinutes:
        request.durationMinutes === undefined ? service.durationMinutes : request.durationMinutes,
      note: request.note,
      channel: request.channel,
      createdBy: member.userId,
    })
    .returning(orderColumns);

  const order = found(saved, 'service_order');
  const { facts, ...event } = await eventOf(tx, member, order);

  await publishEvent(tx, {
    ...event,
    type: 'pms.service.ordered',
    payload: { ...facts, wantedAt: order.wantedAt?.toISOString() ?? null, note: order.note },
    summary: labelOf(order),
  });

  return order;
};

export const cancelOrder = async (
  tx: Tx,
  member: PluginMember,
  order: OrderRow,
  reason: string,
) => {
  const cancelled = await saveOrder(tx, order.id, {
    status: 'cancelled',
    cancelledAt: new Date(),
    cancelReason: reason,
  });

  const { facts, ...event } = await eventOf(tx, member, cancelled);

  await publishEvent(tx, {
    ...event,
    type: 'pms.service.cancelled',
    payload: { ...facts, reason },
    summary: labelOf(cancelled),
  });

  return cancelled;
};
