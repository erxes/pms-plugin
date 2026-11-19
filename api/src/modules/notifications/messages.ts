import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import type { Entity } from '#/db/outbox.ts';
import { nightsOfProperty } from '../inventory/availability.ts';
import {
  amount,
  day,
  folioFacts,
  orderFacts,
  reservationFacts,
  roomFacts,
  serviceOrderFacts,
  stayLine,
  taskFacts,
} from './facts.ts';
import { labelOf } from '../services/model.ts';
import type { NoticeKey } from './notices.ts';
import { dayIn, timeIn } from '#/lib/dates.ts';

export const NoticeEvent = z.object({
  key: z.string().min(1),
  type: z.string(),
  entityId: z.string().min(1),
  payload: z.record(z.string(), z.unknown()),
  actorUserId: z.string().nullable(),
});

export type NoticeEvent = z.infer<typeof NoticeEvent>;

export interface Message {
  title: string;
  body?: string;
  entity: Entity;
  link?: string;
  dedupeKey: string;
  booker?: string;
  creator?: string;
}

const Facts = z.object({
  propertyId: z.string().optional(),
  roomTypeId: z.string().optional(),
  reservationId: z.string().nullable().optional(),
  checkIn: z.string().optional(),
  checkOut: z.string().optional(),
  change: z.string().optional(),
  reason: z.string().optional(),
  amount: z.number().optional(),
  refunded: z.number().optional(),
  currency: z.string().optional(),
  folioId: z.string().optional(),
  roomId: z.string().nullable().optional(),
});

const RESERVATION_TITLES: Partial<Record<NoticeKey, (number: string, facts: Facts) => string>> = {
  'pms.reservation.created': (number) => `New reservation ${number}`,
  'pms.reservation.confirmed': (number) => `Reservation ${number} confirmed`,
  'pms.reservation.changed': (number, facts) =>
    `Reservation ${number} changed${facts.change ? `: ${facts.change}` : ''}`,
  'pms.reservation.cancelled': (number) => `Reservation ${number} cancelled`,
  'pms.reservation.no_show': (number) => `Guest did not arrive: ${number}`,
  'pms.reservation.unplaced': (number) => `${number} paid, but no room is free`,
};

type Facts = z.infer<typeof Facts>;

const reservationMessage = async (
  tx: Tx,
  notice: NoticeKey,
  event: NoticeEvent,
): Promise<Message | null> => {
  const title = RESERVATION_TITLES[notice];
  const reservation = await reservationFacts(tx, event.entityId);

  if (!title || !reservation) return null;

  const facts = Facts.parse(event.payload);
  const details = [stayLine(reservation)];

  if (notice === 'pms.reservation.created') {
    details.push(amount(reservation.total, reservation.currency));
    details.push(`via ${reservation.channel.replace('_', ' ')}`);
  }

  if (facts.reason) details.push(facts.reason);

  return {
    title: title(reservation.number, facts),
    body: details.join(' · '),
    entity: { entityType: 'reservation', entityId: reservation.id },
    dedupeKey: `${notice}:${event.key}`,
    booker: reservation.createdBy,
  };
};

const paymentMessage = async (
  tx: Tx,
  notice: NoticeKey,
  event: NoticeEvent,
): Promise<Message | null> => {
  const facts = Facts.parse(event.payload);
  const folio = facts.folioId ? await folioFacts(tx, facts.folioId) : undefined;

  if (!folio || !facts.currency) return null;

  const reservation = folio.reservationId
    ? await reservationFacts(tx, folio.reservationId)
    : undefined;

  const sum = amount(
    (notice === 'pms.payment.refunded' ? facts.refunded : facts.amount) ?? 0,
    facts.currency,
  );

  const on = reservation?.number ?? folio.number;

  return {
    title: notice === 'pms.payment.refunded' ? `Refunded ${sum} on ${on}` : `${sum} paid on ${on}`,
    body: reservation ? stayLine(reservation) : undefined,
    entity: reservation
      ? { entityType: 'reservation', entityId: reservation.id }
      : { entityType: 'folio', entityId: folio.id },
    dedupeKey: `${notice}:${event.key}`,
    booker: reservation?.createdBy,
  };
};

const availabilityMessage = async (
  tx: Tx,
  notice: NoticeKey,
  event: NoticeEvent,
): Promise<Message | null> => {
  const facts = Facts.parse(event.payload);
  const { propertyId, roomTypeId, checkIn, checkOut } = facts;
  const reservation = await reservationFacts(tx, event.entityId);

  if (!propertyId || !roomTypeId || !checkIn || !checkOut || !reservation) return null;

  const nights = await nightsOfProperty(tx, {
    propertyId,
    from: checkIn,
    to: checkOut,
    roomTypeIds: [roomTypeId],
  });

  const hit = nights.filter((night) => {
    const few = Math.max(1, Math.ceil(night.total / 10));

    return notice === 'pms.availability.sold_out'
      ? night.total > 0 && night.available <= 0
      : night.available > 0 && night.available <= few;
  });

  const [first] = hit;

  if (!first) return null;

  const dates = hit.map((night) => day(night.night)).join(', ');

  return {
    title:
      notice === 'pms.availability.sold_out'
        ? `${reservation.roomType} sold out: ${dates}`
        : `${reservation.roomType} running out: ${first.available} left on ${day(first.night)}`,
    body: `${reservation.property} · after ${reservation.number}`,
    entity: { entityType: 'reservation', entityId: reservation.id },
    dedupeKey: [
      notice,
      roomTypeId,
      hit.map((night) => night.night).join(','),
      notice === 'pms.availability.sold_out'
        ? reservation.id
        : Math.min(...hit.map((night) => night.available)),
    ].join(':'),
  };
};

const workMessage = async (
  tx: Tx,
  notice: NoticeKey,
  event: NoticeEvent,
): Promise<Message | null> => {
  const facts = Facts.parse(event.payload);
  const dedupeKey = `${notice}:${event.key}`;

  if (notice === 'pms.room.out_of_order') {
    const room = await roomFacts(tx, event.entityId);

    return room
      ? {
          title: `Room ${room.number} out of order`,
          body: [room.property, facts.reason].filter(Boolean).join(' · '),
          entity: { entityType: 'room', entityId: room.id },
          dedupeKey,
        }
      : null;
  }

  if (notice === 'pms.housekeeping.assigned' || notice === 'pms.housekeeping.inspection_due') {
    const task = await taskFacts(tx, event.entityId);
    const what = task?.type.replace('_', ' ');

    return task
      ? {
          title:
            notice === 'pms.housekeeping.assigned'
              ? `Cleaning for you: room ${task.room}, ${what}`
              : `Room ${task.room} ready to inspect`,
          entity: { entityType: 'housekeeping_task', entityId: task.id },
          dedupeKey,
          creator: task.createdBy,
        }
      : null;
  }

  const order = await orderFacts(tx, event.entityId);

  if (!order) return null;

  const TITLES: Partial<Record<NoticeKey, string>> = {
    'pms.maintenance.opened': `New maintenance ${order.number}: ${order.place}`,
    'pms.maintenance.assigned': `Maintenance for you: ${order.number}, ${order.place}`,
    'pms.maintenance.done': `Repair done: ${order.number}, ${order.place}`,
  };

  const title = TITLES[notice];

  return title
    ? {
        title,
        body: order.description.slice(0, 300),
        entity: { entityType: 'maintenance_order', entityId: order.id },
        dedupeKey,
        creator: order.createdBy,
      }
    : null;
};

const serviceMessage = async (
  tx: Tx,
  notice: NoticeKey,
  event: NoticeEvent,
): Promise<Message | null> => {
  const order = await serviceOrderFacts(tx, event.entityId);

  if (!order) return null;

  const where = order.room ? `room ${order.room}` : order.number;

  return {
    title:
      notice === 'pms.service.guest_cancelled'
        ? `Guest cancelled: ${labelOf(order)}, ${where}`
        : `Service ordered: ${labelOf(order)}, ${where}`,
    body: [
      order.property,
      order.wantedAt
        ? `for ${day(dayIn(order.timezone, order.wantedAt))}, ${timeIn(order.timezone, order.wantedAt)}`
        : null,
      order.note.slice(0, 300),
    ]
      .filter(Boolean)
      .join(' · '),
    entity: { entityType: 'service_order', entityId: order.id },
    dedupeKey: `${notice}:${event.key}`,
  };
};

export const messageOf = (tx: Tx, notice: NoticeKey, event: NoticeEvent) => {
  if (notice.startsWith('pms.reservation.')) return reservationMessage(tx, notice, event);

  if (notice.startsWith('pms.payment.')) return paymentMessage(tx, notice, event);

  if (notice.startsWith('pms.availability.')) return availabilityMessage(tx, notice, event);

  if (notice.startsWith('pms.service.')) return serviceMessage(tx, notice, event);

  return workMessage(tx, notice, event);
};
