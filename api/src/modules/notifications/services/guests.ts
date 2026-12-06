import { z } from 'zod';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { timelineOf } from '#/db/outbox.ts';
import { portalOf } from '#/modules/website/services/corePortal.ts';
import { inOrder } from '#/lib/sequence.ts';
import {
  amount,
  folioFacts,
  hashed,
  type ReservationFacts,
  reservationFacts,
  stayLine,
} from '../queries/facts.ts';
import { type GuestKey, type GuestRule, guestMessagesFor } from '../rules/guestRules.ts';
import { propertyOfEvent, savedGuestRules } from './queue.ts';
import type { NoticeEvent } from '../types/model.ts';
import { refusedIsDone } from '../utils/refused.ts';

const Facts = z.object({
  folioId: z.string().optional(),
  amount: z.number().optional(),
  currency: z.string().optional(),
  change: z.string().optional(),
  refundDue: z.number().optional(),
  status: z.string().optional(),
});

export interface GuestNote {
  key: GuestKey;
  dedupeKey: string;
  rule: GuestRule;
  customerId: string;
  reservationId: string;
  propertyId: string;
  title: string;
  body: string;
}

const reservationOf = async (tx: Tx, key: GuestKey, event: NoticeEvent) => {
  if (key !== 'pms.guest.paid') return reservationFacts(tx, event.entityId);

  const { folioId } = Facts.parse(event.payload);
  const folio = folioId ? await folioFacts(tx, folioId) : undefined;

  return folio?.reservationId ? reservationFacts(tx, folio.reservationId) : undefined;
};

const wordsOf = (key: GuestKey, reservation: ReservationFacts, event: NoticeEvent) => {
  const facts = Facts.parse(event.payload);
  const { number, property } = reservation;
  const total = `Total ${amount(reservation.total, reservation.currency)}`;

  switch (key) {
    case 'pms.guest.confirmed':
      return {
        title: `${property}: booking ${number} is confirmed`,
        body: `${stayLine(reservation)} · ${total}`,
      };
    case 'pms.guest.changed':
      return facts.status === 'confirmed' && facts.change === 'stay changed'
        ? {
            title: `${property}: booking ${number} has changed`,
            body: `${stayLine(reservation)} · ${total}`,
          }
        : null;
    case 'pms.guest.cancelled':
      return {
        title: `${property}: booking ${number} is cancelled`,
        body: [
          stayLine(reservation),
          facts.refundDue ? `Refund due ${amount(facts.refundDue, reservation.currency)}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
      };
    case 'pms.guest.paid':
      return facts.amount && facts.currency
        ? {
            title: `${property} received ${amount(facts.amount, facts.currency)} for ${number}`,
            body: stayLine(reservation),
          }
        : null;
    case 'pms.guest.arriving':
      return null;
  }
};

const dueNotes = (orgId: string, event: NoticeEvent, keys: GuestKey[]) =>
  withOrg(orgId, async (tx) => {
    const rules = await savedGuestRules(tx, await propertyOfEvent(tx, event.payload));
    const due: GuestNote[] = [];

    await inOrder(keys, async (key) => {
      const rule = rules.find((row) => row.message === key);

      if (!rule?.on) return;

      const reservation = await reservationOf(tx, key, event);
      const words = reservation && wordsOf(key, reservation, event);

      if (!reservation?.customerId || !words) return;

      due.push({
        key,
        dedupeKey: `${key}:${event.key}`,
        rule,
        customerId: reservation.customerId,
        reservationId: reservation.id,
        propertyId: reservation.propertyId,
        ...words,
      });
    });

    return due;
  });

/** Shown on the property's website, where its guests sign in. */
export const sendGuestNote = (orgId: string, note: GuestNote) =>
  refusedIsDone(orgId, note.key, async () => {
    const { created } = await core.forOrg(orgId).customerNotifications.create({
      portalId: await portalOf(orgId, note.propertyId),
      customerIds: [note.customerId],
      kind: note.key,
      title: note.title.slice(0, 200),
      body: note.body.slice(0, 2000),
      channels: note.rule.channels,
      dedupeKey: hashed(note.dedupeKey),
      entityType: timelineOf('reservation'),
      entityId: note.reservationId,
    });

    return created;
  });

export const sendGuestMessages = async (orgId: string, event: NoticeEvent) => {
  const keys = guestMessagesFor(event.type);

  if (!keys.length) return 0;

  let sent = 0;

  await inOrder(await dueNotes(orgId, event, keys), async (note) => {
    sent += await sendGuestNote(orgId, note);
  });

  return sent;
};
