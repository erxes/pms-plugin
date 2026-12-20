import type { Tx } from '#/db/client.ts';
import type { CHANNELS } from '#/db/schema/reservations.ts';
import { nightsOfProperty } from '#/modules/inventory/queries/availability.ts';
import { CANCELLED_ONLINE } from '#/modules/reservations/rules/cancelled.ts';
import { amount, day, folioFacts, reservationFacts, stayLine } from '../queries/facts.ts';
import { Facts, type Message, type NoticeEvent } from '../types/model.ts';
import type { NoticeKey } from '../rules/notices.ts';
import { channelMessage } from './channelMessages.ts';
import type { Values } from '#/lib/sentences.ts';
import { type NoticeText, said } from './words.ts';
import { serviceMessage, workMessage } from './workMessages.ts';

const CREATED: Record<(typeof CHANNELS)[number], NoticeText> = {
  direct: 'New reservation {{number}}',
  walk_in: 'New reservation {{number}}, walk-in',
  phone: 'New reservation {{number}}, by phone',
  website: 'New reservation {{number}}, from the website',
  ota: 'New reservation {{number}}, from an OTA',
  agent: 'New reservation {{number}}, from an agent',
  api: 'New reservation {{number}}, through the API',
};

/** What `pms.reservation.updated` says changed, as the modules write it. */
const CHANGES: Record<string, NoticeText> = {
  'stay changed': 'Reservation {{number}} changed: stay changed',
  'stay extended': 'Reservation {{number}} changed: stay extended',
  'details changed': 'Reservation {{number}} changed: details changed',
  'customer changed': 'Reservation {{number}} changed: customer changed',
  'room unassigned': 'Reservation {{number}} changed: room unassigned',
};

const ROOM_ASSIGNED = /^room (?<room>.+) assigned$/;

const changed = (change: string | undefined): [NoticeText, Values] => {
  if (!change) return ['Reservation {{number}} changed', {}];

  const room = ROOM_ASSIGNED.exec(change)?.groups?.room;

  if (room) return ['Reservation {{number}} changed: room {{room}} assigned', { room }];

  return [CHANGES[change] ?? 'Reservation {{number}} changed: {{change}}', { change }];
};

const TITLES: Partial<Record<NoticeKey, NoticeText>> = {
  'pms.reservation.confirmed': 'Reservation {{number}} confirmed',
  'pms.reservation.cancelled': 'Reservation {{number}} cancelled',
  'pms.reservation.no_show': 'Guest did not arrive: {{number}}',
  'pms.reservation.unplaced': '{{number}} paid, but no room is free',
};

const joined = (parts: (string | undefined)[]) => parts.filter(Boolean).join(' · ');

const reservationMessage = async (
  tx: Tx,
  notice: NoticeKey,
  event: NoticeEvent,
): Promise<Message | null> => {
  const reservation = await reservationFacts(tx, event.entityId);

  if (!reservation) return null;

  const facts = Facts.parse(event.payload);
  const created = notice === 'pms.reservation.created';
  const [changeTitle, changeValues] = changed(facts.change);

  // The website's own reason is words, so the title says it and the member's language applies.
  const online = facts.reason === CANCELLED_ONLINE;

  const title = created
    ? CREATED[reservation.channel]
    : notice === 'pms.reservation.changed'
      ? changeTitle
      : online
        ? 'Reservation {{number}} cancelled by the guest on the website'
        : TITLES[notice];

  if (!title) return null;

  return {
    ...said(title, { ...changeValues, number: reservation.number }),
    body: joined([
      stayLine(reservation),
      created ? amount(reservation.total, reservation.currency) : undefined,
      online ? undefined : facts.reason,
    ]),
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

  const refunded = notice === 'pms.payment.refunded';
  const sum = amount((refunded ? facts.refunded : facts.amount) ?? 0, facts.currency);

  return {
    ...said(refunded ? 'Refunded {{sum}} on {{on}}' : '{{sum}} paid on {{on}}', {
      sum,
      on: reservation?.number ?? folio.number,
    }),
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
  const { propertyId, roomTypeId, checkIn, checkOut } = Facts.parse(event.payload);
  const reservation = await reservationFacts(tx, event.entityId);

  if (!propertyId || !roomTypeId || !checkIn || !checkOut || !reservation) return null;

  const nights = await nightsOfProperty(tx, {
    propertyId,
    from: checkIn,
    to: checkOut,
    roomTypeIds: [roomTypeId],
  });

  const soldOut = notice === 'pms.availability.sold_out';

  const hit = nights.filter((night) => {
    const few = Math.max(1, Math.ceil(night.total / 10));

    return soldOut
      ? night.total > 0 && night.available <= 0
      : night.available > 0 && night.available <= few;
  });

  const [first] = hit;

  if (!first) return null;

  const title = soldOut
    ? said('{{roomType}} sold out: {{dates}}', {
        roomType: reservation.roomType,
        dates: hit.map((night) => day(night.night)).join(', '),
      })
    : said('{{roomType}} running out: {{left}} left on {{date}}', {
        roomType: reservation.roomType,
        left: first.available,
        date: day(first.night),
      });

  // The booking that took the rooms is part of the key: when rooms come back and run out
  // again, the next booking tells the team again.
  return {
    ...title,
    body: `${reservation.property} · ${reservation.number}`,
    entity: { entityType: 'reservation', entityId: reservation.id },
    dedupeKey: [
      notice,
      roomTypeId,
      hit.map((night) => night.night).join(','),
      Math.min(...hit.map((night) => night.available)),
      reservation.id,
    ].join(':'),
  };
};

export const messageOf = (tx: Tx, notice: NoticeKey, event: NoticeEvent) => {
  if (notice.startsWith('pms.reservation.')) return reservationMessage(tx, notice, event);

  if (notice.startsWith('pms.payment.')) return paymentMessage(tx, notice, event);

  if (notice.startsWith('pms.availability.')) return availabilityMessage(tx, notice, event);

  if (notice.startsWith('pms.service.')) return serviceMessage(tx, notice, event);

  if (notice.startsWith('pms.channel.')) return channelMessage(tx, notice, event);

  return workMessage(tx, notice, event);
};
