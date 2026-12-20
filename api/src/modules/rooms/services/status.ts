import type { PluginMember } from '@erxes/plugin-sdk';
import { eq, getTableColumns, type SQL, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { publishEvent, recordAudit } from '#/db/outbox.ts';
import { ROOM_STATES, type ROOM_STATUSES, rooms } from '#/db/schema/property.ts';
import { found } from '#/lib/errors.ts';
import { filled } from '#/lib/sentences.ts';
import { type RoomCause, roomCause, type Summary } from '#/manifest/summaries.ts';

// `notes` is the old free text, now a room note in `pms_notes`: nothing reads it.
const { orgId, notes, ...columns } = getTableColumns(rooms);

export const roomColumns = columns;

export type RoomRow = Omit<typeof rooms.$inferSelect, 'orgId' | 'notes'>;

export type RoomStatus = (typeof ROOM_STATUSES)[number];

export type RoomState = (typeof ROOM_STATES)[number];

export const Room = createSelectSchema(rooms)
  .omit({ orgId: true, notes: true })
  .extend({ state: z.enum(ROOM_STATES) });

export const stateOn = (today: string | SQL) => sql<RoomState>`coalesce((
  select b.kind from pms_room_blocks b
  where b.room_id = "pms_rooms"."id" and b.released_at is null and b.from_date <= ${today}
    and (b.to_date is null or b.to_date > ${today})
  order by b.created_at desc limit 1), "pms_rooms"."status")`;

/**
 * What core's timeline says about a room's status: what it became and why, as a sentence it
 * translates. A reason someone typed is a value in it, never part of the sentence.
 */
export const statusSummary = (room: Pick<RoomRow, 'number'>, cause: RoomCause): Summary => ({
  text: `Room {{room}} ${cause.text}`,
  values: { ...cause.values, room: room.number },
});

/** The event's reason: the one someone typed, else why PMS changed the status, if it says. */
export const reasonOf = ({ cause, reason }: { cause: RoomCause; reason?: string }) =>
  reason || filled(cause.text.split(': ').slice(1).join(': '), cause.values);

/** A status a member set by hand, said with the reason they typed. */
export const byHand = (status: Exclude<RoomStatus, 'occupied'>, reason = '') => {
  const words = BY_HAND[status];

  return reason ? roomCause(`${words}: {{reason}}`, { reason }) : roomCause(words, {});
};

const BY_HAND = {
  vacant_clean: 'is vacant and clean: Set by hand',
  vacant_dirty: 'is vacant and dirty: Set by hand',
  inspected: 'is inspected: Set by hand',
} as const;

export const loadRoom = async (tx: Tx, id: string) =>
  found((await tx.select(columns).from(rooms).where(eq(rooms.id, id)))[0], 'room');

/** The room as it is now, kept from changing until the transaction ends. */
export const lockRoom = async (tx: Tx, id: string) =>
  found((await tx.select(columns).from(rooms).where(eq(rooms.id, id)).for('update'))[0], 'room');

export const roomWithState = async (tx: Tx, id: string, today: string) =>
  found(
    (
      await tx
        .select({ ...columns, state: stateOn(today) })
        .from(rooms)
        .where(eq(rooms.id, id))
    )[0],
    'room',
  );

export const changeRoomStatus = async (
  tx: Tx,
  member: PluginMember,
  { id }: Pick<RoomRow, 'id'>,
  change: { status: RoomStatus; cause: RoomCause; reason?: string },
) => {
  // What the caller read may be old: the status in the row decides, under its lock.
  const room = await lockRoom(tx, id);

  if (room.status === change.status) return room;

  const [saved] = await tx
    .update(rooms)
    .set({ status: change.status })
    .where(eq(rooms.id, room.id))
    .returning(columns);

  const payload = {
    roomId: room.id,
    number: room.number,
    propertyId: room.propertyId,
    from: room.status,
    to: change.status,
    reason: reasonOf(change),
  };

  await publishEvent(tx, {
    orgId: member.orgId,
    propertyId: room.propertyId,
    type: 'pms.room.status_changed',
    entityType: 'room',
    entityId: room.id,
    payload,
    summary: statusSummary(room, change.cause),
    actorUserId: member.userId,
  });
  await recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: 'pms.room.status_changed',
    targetType: 'room',
    targetId: room.id,
    targetLabel: room.number,
    changes: payload,
  });

  return found(saved, 'room');
};
