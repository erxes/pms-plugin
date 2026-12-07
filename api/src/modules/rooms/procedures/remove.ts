import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, exists, inArray, or, sql, type Column } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { housekeepingTasks, maintenanceOrders } from '#/db/schema/operations.ts';
import { roomBlocks, rooms } from '#/db/schema/property.ts';
import { reservations, stayRooms, stays } from '#/db/schema/reservations.ts';
import { todayIn } from '#/lib/dates.ts';
import { fail, found } from '#/lib/errors.ts';
import { Id } from '#/lib/validation.ts';
import { writes } from '#/orpc.ts';
import { inProperty, ofRecord, Within } from '#/modules/access/scope.ts';
import { assertNotOversold, lockRoomTypes } from '#/modules/inventory/availability.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { loadRoomType } from '#/modules/properties/procedures/roomTypes.ts';
import { lockRoom } from '../services/status.ts';
import { assertNotReserved } from './rooms.ts';
import { removeNotesOf } from '#/modules/notes/services/notes.ts';
import { inOrder } from '#/lib/sequence.ts';

/** Whether any row points at the room: what its foreign keys would refuse a delete over. */
const hasHistory = async (tx: Tx, id: string) => {
  const refers = (table: PgTable, roomId: Column) =>
    exists(
      tx
        .select({ one: sql`1` })
        .from(table)
        .where(eq(roomId, id)),
    );

  const [row] = await tx
    .select({
      used: sql<boolean>`${or(
        refers(reservations, reservations.roomId),
        refers(stays, stays.roomId),
        refers(stayRooms, stayRooms.roomId),
        refers(housekeepingTasks, housekeepingTasks.roomId),
        refers(maintenanceOrders, maintenanceOrders.roomId),
        refers(roomBlocks, roomBlocks.roomId),
      )}`,
    })
    .from(rooms)
    .where(eq(rooms.id, id));

  return found(row, 'room').used;
};

/** Deletes or archives one locked room, refusing it while occupied or booked from today on. */
const removeLocked = async (
  tx: Tx,
  member: PluginMember,
  room: Awaited<ReturnType<typeof lockRoom>>,
  action: 'archive' | 'remove',
) => {
  if (room.archivedAt) return false;

  if (room.status === 'occupied') {
    throw fail('ROOM_OCCUPIED', `Room ${room.number} is occupied: check the guest out first`);
  }

  const property = await loadProperty(tx, room.propertyId);
  const today = todayIn(property.timezone);

  await lockRoomTypes(tx, [room.roomTypeId]);
  await assertNotReserved(tx, room, today);

  const deleted = action === 'remove' && !(await hasHistory(tx, room.id));

  if (deleted) {
    await tx.delete(rooms).where(eq(rooms.id, room.id));
    await removeNotesOf(tx, 'room', [room.id]);
  } else {
    await tx
      .update(rooms)
      .set({ archivedAt: new Date(), sellable: false })
      .where(eq(rooms.id, room.id));
  }

  if (room.sellable) {
    await assertNotOversold(tx, {
      propertyId: property.id,
      roomType: await loadRoomType(tx, room.roomTypeId),
      from: today,
      to: null,
    });
  }

  await recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: deleted ? 'pms.room.deleted' : 'pms.room.archived',
    targetType: 'room',
    targetId: room.id,
    targetLabel: room.number,
  });

  return deleted;
};

const removeOne = (action: 'archive' | 'remove', summary: string) =>
  writes(PERMISSIONS.roomManage)
    .use(ofRecord('room'))
    .route({ summary })
    .input(Within.extend({ id: Id }))
    .output(z.object({ id: z.string(), deleted: z.boolean() }))
    .handler(async ({ input, context: { tx, member } }) => {
      const room = await lockRoom(tx, input.id);

      return { id: room.id, deleted: await removeLocked(tx, member, room, action) };
    });

export const archive = removeOne(
  'archive',
  'Archive a room and stop selling it, even if it has never been used',
);

export const remove = removeOne(
  'remove',
  'Delete a never-used room, or archive one with history; fails while it is booked from today on or occupied',
);

/**
 * Deletes or archives many of a property's rooms at once, as one change: a room it does not have
 * is NOT_FOUND, and one that is occupied or booked refuses the whole batch, naming the room.
 */
export const removeMany = writes(PERMISSIONS.roomManage)
  .use(inProperty())
  .route({ summary: "Delete or archive many of a property's rooms at once; all or none" })
  .input(z.object({ propertyId: Id, ids: z.array(Id).min(1).max(100) }))
  .output(z.object({ deleted: z.int(), archived: z.int() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const ids = [...new Set(input.ids)].toSorted();

    const owned = await tx
      .select({ id: rooms.id })
      .from(rooms)
      .where(and(inArray(rooms.id, ids), eq(rooms.propertyId, input.propertyId)));

    if (owned.length !== ids.length) found(undefined, 'room');

    let deleted = 0;

    await inOrder(ids, async (id) => {
      if (await removeLocked(tx, member, await lockRoom(tx, id), 'remove')) deleted += 1;
    });

    return { deleted, archived: ids.length - deleted };
  });
