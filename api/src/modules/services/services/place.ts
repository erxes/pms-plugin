import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { rooms } from '#/db/schema/property.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { serviceOrders, services, type ServiceWindow } from '#/db/schema/services.ts';
import { dayIn, timeIn, weekdayOf } from '#/lib/dates.ts';
import { lockReservation } from '#/modules/reservations/models/model.ts';
import { Id, Money, Text } from '#/lib/validation.ts';
import {
  DurationMinutes,
  labelOf,
  openOrders,
  orderColumns,
  type OrderRow,
  saveOrder,
  selectServices,
} from '../models/model.ts';
import { fail, found } from '#/lib/errors.ts';
import { confirmDue } from '#/modules/pricing/confirm.ts';
import { servicePrices } from './price.ts';
import { touchDoc } from '#/modules/stock/documents.ts';
import { placeAt } from '#/modules/stock/places.ts';
import type { StockDoc } from '#/modules/stock/lines.ts';

/** Whether a menu service sells goods. */
export const serviceSellsGoods = async (tx: Tx, serviceId: string) =>
  (await tx.$count(services, and(eq(services.id, serviceId), eq(services.goods, true)))) > 0;

/** A service order is one core stock document: open it holds its goods, done it took them. */
export const serviceOrderDoc = (orderId: string): StockDoc => ({
  docType: 'serviceOrder',
  docId: orderId,
});

/** What the desk or a guest asks for; the guest's routes name the stay by its number. */
export const OrderFields = z.object({
  serviceId: Id,
  expectedUnitPrice: Money.optional(),
  quantity: z.int().min(1).max(99).default(1),
  // A time, as the typed client sends it or as ISO text: nothing else is read as a date.
  wantedAt: z
    .union([z.date(), z.iso.datetime({ offset: true })])
    .pipe(z.coerce.date())
    .nullable()
    .default(null),
  durationMinutes: DurationMinutes,
  note: Text.default(''),
});

interface OrderRequest extends z.infer<typeof OrderFields> {
  /** The new order's id, so its stock document is named before it is saved. */
  id: string;
  reservationId: string;
  channel: OrderRow['channel'];
  /** A guest's app sends one, so an order sent twice is one order. */
  idempotencyKey?: string;
}

/** Every open order holds a check-out back until staff settle it, so a stay keeps this many. */
const MAX_OPEN_ORDERS = 20;

const sentBefore = async (tx: Tx, request: OrderRequest) => {
  if (!request.idempotencyKey) return null;

  const [order] = await tx
    .select(orderColumns)
    .from(serviceOrders)
    .where(
      and(
        eq(serviceOrders.reservationId, request.reservationId),
        eq(serviceOrders.idempotencyKey, request.idempotencyKey),
      ),
    );

  if (order && order.serviceId !== request.serviceId) {
    throw fail('TAKEN', 'That idempotencyKey was used for another order', {
      field: 'idempotencyKey',
    });
  }

  return order ?? null;
};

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
    propertyId: order.propertyId,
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

const overnight = ({ opensAt, closesAt }: ServiceWindow) =>
  opensAt !== null && closesAt !== null && closesAt < opensAt;

const openInWeek = (weekly: (ServiceWindow | null)[], day: string, time: string) => {
  const weekday = weekdayOf(day);
  const current = weekly[weekday];
  const previous = weekly[(weekday + 6) % 7];

  return (
    (current !== null &&
      current !== undefined &&
      (current.opensAt === null || time >= current.opensAt) &&
      (overnight(current) || current.closesAt === null || time <= current.closesAt)) ||
    (previous !== null &&
      previous !== undefined &&
      overnight(previous) &&
      previous.closesAt !== null &&
      time <= previous.closesAt)
  );
};

/** A wanted time is a request, but one the hotel could meet: during the stay, in the line's hours. */
const assertWanted = (
  wantedAt: Date,
  stay: { checkIn: string; checkOut: string },
  service: ServiceWindow & {
    name: string;
    timezone: string;
    weeklyHours: (ServiceWindow | null)[] | null;
  },
) => {
  const { checkIn, checkOut } = stay;
  const day = dayIn(service.timezone, wantedAt);

  if (day < checkIn || day > checkOut) {
    throw fail('OUTSIDE_STAY', `The stay runs from ${checkIn} to ${checkOut}`, {
      checkIn,
      checkOut,
    });
  }

  const { opensAt, closesAt } = service;
  const time = timeIn(service.timezone, wantedAt);
  const after = opensAt === null || time >= opensAt;
  const before = closesAt === null || time <= closesAt;

  const open = service.weeklyHours
    ? openInWeek(service.weeklyHours, day, time)
    : overnight(service)
      ? after || before
      : after && before;

  if (!open) {
    throw fail('SERVICE_CLOSED', `${service.name} is not open then`, {
      opensAt: service.weeklyHours ? null : opensAt,
      closesAt: service.weeklyHours ? null : closesAt,
    });
  }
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

  const repeated = await sentBefore(tx, request);

  if (repeated) return repeated;

  if ((await openOrders(tx, reservation.id)) >= MAX_OPEN_ORDERS) {
    throw fail(
      'TOO_MANY_ORDERS',
      `Reservation ${reservation.number} already has ${MAX_OPEN_ORDERS} open service orders`,
      { max: MAX_OPEN_ORDERS },
    );
  }

  const [line] = await selectServices(tx)
    .where(
      and(
        eq(services.id, request.serviceId),
        eq(services.propertyId, reservation.propertyId),
        eq(services.active, true),
      ),
    )
    .for('share', { of: services });

  const service = found(line, 'service');

  if (service.currency !== reservation.currency) {
    throw fail(
      'CURRENCY_MISMATCH',
      `${service.name} is priced in ${service.currency}, the stay in ${reservation.currency}`,
      { currency: reservation.currency },
    );
  }

  if (request.wantedAt) assertWanted(request.wantedAt, reservation, service);

  const price = await servicePrices(tx, reservation.propertyId);
  const unitPrice = price(service, request.quantity);
  confirmDue(
    unitPrice * request.quantity,
    request.expectedUnitPrice === undefined
      ? undefined
      : request.expectedUnitPrice * request.quantity,
  );

  const [saved] = await tx
    .insert(serviceOrders)
    .values({
      id: request.id,
      orgId: member.orgId,
      propertyId: reservation.propertyId,
      reservationId: reservation.id,
      serviceId: service.id,
      kitchenOutletId: service.kitchenOutletId,
      name: service.name,
      quantity: request.quantity,
      unitPrice,
      wantedAt: request.wantedAt,
      durationMinutes:
        request.durationMinutes === undefined ? service.durationMinutes : request.durationMinutes,
      note: request.note,
      channel: request.channel,
      idempotencyKey: request.idempotencyKey,
      ...(service.kitchenOutletId
        ? await placeAt(tx, service.kitchenOutletId, { goods: service.goods })
        : {}),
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

/** `by` says who took it back: staff are told when it was the guest, who may have been served. */
export const cancelOrder = async (
  tx: Tx,
  member: PluginMember,
  order: OrderRow,
  reason: string,
  by: OrderRow['channel'],
) => {
  const cancelled = await saveOrder(tx, order.id, {
    status: 'cancelled',
    cancelledAt: new Date(),
    cancelReason: reason,
  });

  // The goods it held go back.
  await touchDoc(tx, serviceOrderDoc(order.id));

  const { facts, ...event } = await eventOf(tx, member, cancelled);

  await publishEvent(tx, {
    ...event,
    type: 'pms.service.cancelled',
    payload: { ...facts, reason, by },
    summary: labelOf(cancelled),
  });

  return cancelled;
};
