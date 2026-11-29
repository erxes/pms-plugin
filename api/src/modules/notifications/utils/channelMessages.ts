import type { Tx } from '#/db/client.ts';
import { connectionFacts, day, reservationFacts } from '../queries/facts.ts';
import { Facts, type Message, type NoticeEvent } from '../types/model.ts';
import type { NoticeKey } from '../rules/notices.ts';
import { said } from './words.ts';

const joined = (parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' · ');

/** A connection the channel manager keeps refusing: nothing reaches the OTAs until it is fixed. */
const failingMessage = async (tx: Tx, event: NoticeEvent, dedupeKey: string) => {
  const connection = await connectionFacts(tx, event.entityId);

  if (!connection) return null;

  return {
    ...said('{{property}}: OTAs are not getting updates', { property: connection.property }),
    body: Facts.parse(event.payload).error || undefined,
    entity: { entityType: 'channel' as const, entityId: connection.id },
    dedupeKey,
  };
};

/** An OTA booking PMS could not apply: the link opens it, with what to fix and Retry. */
const attentionMessage = async (tx: Tx, event: NoticeEvent, dedupeKey: string) => {
  const connection = await connectionFacts(tx, event.entityId);
  const facts = Facts.parse(event.payload);

  if (!connection || !facts.channelBookingId) return null;

  return {
    ...said('{{ota}} booking {{reference}} needs attention', {
      ota: facts.ota ?? 'OTA',
      reference: facts.otaReference ?? '',
    }),
    body: joined([connection.property, facts.issue]),
    entity: { entityType: 'channel' as const, entityId: connection.id },
    link: `/pms/channel-bookings/${facts.channelBookingId}`,
    dedupeKey,
  };
};

/** An OTA sold a room that was not free: someone moves a guest before they arrive. */
const oversoldMessage = async (tx: Tx, event: NoticeEvent, dedupeKey: string) => {
  const reservation = await reservationFacts(tx, event.entityId);
  const { nights, ota, short } = Facts.parse(event.payload);

  if (!reservation || !nights?.length) return null;

  return {
    ...said('{{roomType}} oversold by {{short}}: {{dates}}', {
      roomType: reservation.roomType,
      short: short ?? 1,
      dates: nights.map(day).join(', '),
    }),
    body: joined([reservation.property, reservation.number, ota]),
    entity: { entityType: 'reservation' as const, entityId: reservation.id },
    dedupeKey,
  };
};

export const channelMessage = (
  tx: Tx,
  notice: NoticeKey,
  event: NoticeEvent,
): Promise<Message | null> => {
  const dedupeKey = `${notice}:${event.key}`;

  if (notice === 'pms.channel.failing') return failingMessage(tx, event, dedupeKey);

  if (notice === 'pms.channel.needs_attention') return attentionMessage(tx, event, dedupeKey);

  return oversoldMessage(tx, event, dedupeKey);
};
