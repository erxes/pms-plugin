import type { Tx } from '#/db/client.ts';
import type { TASK_TYPES } from '#/db/schema/operations.ts';
import { dayIn, timeIn } from '#/lib/dates.ts';
import { labelOf } from '#/modules/services/models/model.ts';
import { day, orderFacts, roomFacts, serviceOrderFacts, taskFacts } from '../queries/facts.ts';
import { Facts, type Message, type NoticeEvent } from '../types/model.ts';
import type { NoticeKey } from '../rules/notices.ts';
import { type NoticeText, said } from './words.ts';

const CLEANING: Record<(typeof TASK_TYPES)[number], NoticeText> = {
  checkout: 'Cleaning for you: room {{room}}, check-out clean',
  stayover: 'Cleaning for you: room {{room}}, stayover clean',
  deep_clean: 'Cleaning for you: room {{room}}, deep clean',
  touch_up: 'Cleaning for you: room {{room}}, touch-up',
};

/** A repair's title when it is in a room, and when it is somewhere else in the hotel. */
const REPAIRS: Partial<Record<NoticeKey, readonly [NoticeText, NoticeText]>> = {
  'pms.maintenance.opened': [
    'New maintenance {{number}}: room {{room}}',
    'New maintenance {{number}}: {{property}}',
  ],
  'pms.maintenance.assigned': [
    'Maintenance for you: {{number}}, room {{room}}',
    'Maintenance for you: {{number}}, {{property}}',
  ],
  'pms.maintenance.done': [
    'Repair done: {{number}}, room {{room}}',
    'Repair done: {{number}}, {{property}}',
  ],
};

const joined = (parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' · ');

const roomMessage = async (tx: Tx, event: NoticeEvent, dedupeKey: string) => {
  const room = await roomFacts(tx, event.entityId);

  if (!room) return null;

  return {
    ...said('Room {{room}} out of order', { room: room.number }),
    body: joined([room.property, Facts.parse(event.payload).reason]),
    entity: { entityType: 'room' as const, entityId: room.id },
    dedupeKey,
  };
};

const taskMessage = async (tx: Tx, notice: NoticeKey, event: NoticeEvent, dedupeKey: string) => {
  const task = await taskFacts(tx, event.entityId);

  if (!task) return null;

  const title =
    notice === 'pms.housekeeping.assigned' ? CLEANING[task.type] : 'Room {{room}} ready to inspect';

  return {
    ...said(title, { room: task.room }),
    entity: { entityType: 'housekeeping_task' as const, entityId: task.id },
    dedupeKey,
    creator: task.createdBy,
  };
};

export const workMessage = async (
  tx: Tx,
  notice: NoticeKey,
  event: NoticeEvent,
): Promise<Message | null> => {
  const dedupeKey = `${notice}:${event.key}`;

  if (notice === 'pms.room.out_of_order') return roomMessage(tx, event, dedupeKey);

  if (notice.startsWith('pms.housekeeping.')) return taskMessage(tx, notice, event, dedupeKey);

  const order = await orderFacts(tx, event.entityId);
  const titles = REPAIRS[notice];

  if (!order || !titles) return null;

  const [inRoom, elsewhere] = titles;

  return {
    ...said(order.room ? inRoom : elsewhere, {
      number: order.number,
      room: order.room ?? '',
      property: order.property,
    }),
    body: order.description.slice(0, 300),
    entity: { entityType: 'maintenance_order', entityId: order.id },
    dedupeKey,
    creator: order.createdBy,
  };
};

export const serviceMessage = async (
  tx: Tx,
  notice: NoticeKey,
  event: NoticeEvent,
): Promise<Message | null> => {
  const order = await serviceOrderFacts(tx, event.entityId);

  if (!order) return null;

  const cancelled = notice === 'pms.service.guest_cancelled';

  const inRoom = cancelled
    ? 'Guest cancelled: {{service}}, room {{room}}'
    : 'Service ordered: {{service}}, room {{room}}';

  const noRoom = cancelled
    ? 'Guest cancelled: {{service}}, {{number}}'
    : 'Service ordered: {{service}}, {{number}}';

  return {
    ...said(order.room ? inRoom : noRoom, {
      service: labelOf(order),
      room: order.room ?? '',
      number: order.number,
    }),
    body: joined([
      order.property,
      order.wantedAt
        ? `${day(dayIn(order.timezone, order.wantedAt))}, ${timeIn(order.timezone, order.wantedAt)}`
        : null,
      order.note.slice(0, 300),
    ]),
    entity: { entityType: 'service_order', entityId: order.id },
    dedupeKey: `${notice}:${event.key}`,
  };
};
