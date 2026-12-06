import { and, eq, exists, isNull, or, sql, type Column } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { channelRateMaps, channelRoomMaps } from '#/db/schema/channels.ts';
import { rooms, roomTypes } from '#/db/schema/property.ts';
import { rateRestrictions, rates } from '#/db/schema/rates.ts';
import { holds, reservations } from '#/db/schema/reservations.ts';
import { fail, found } from '#/lib/errors.ts';
import { Id } from '#/lib/validation.ts';
import { callsCore } from '#/orpc.ts';
import { ofRecord, Within } from '#/modules/access/scope.ts';
import { lockRoomTypes } from '#/modules/inventory/availability.ts';
import { withdrawProduct } from '#/modules/sync/core-products.ts';
import { loadRoomType } from './roomTypes.ts';
import { removeNotesOf } from '#/modules/notes/services/notes.ts';

/** Whether a room, booking or hold points at the room type: what keeps its row. */
const hasHistory = async (tx: Tx, id: string) => {
  const refers = (table: PgTable, roomTypeId: Column) =>
    exists(
      tx
        .select({ one: sql`1` })
        .from(table)
        .where(eq(roomTypeId, id)),
    );

  const [row] = await tx
    .select({
      used: sql<boolean>`${or(
        refers(rooms, rooms.roomTypeId),
        refers(reservations, reservations.roomTypeId),
        refers(holds, holds.roomTypeId),
      )}`,
    })
    .from(roomTypes)
    .where(eq(roomTypes.id, id));

  return found(row, 'room_type').used;
};

/**
 * Deletes a room type nothing was ever booked or built on, with its prices, restrictions and
 * channel mappings, and archives its product in core. One with history is made inactive instead,
 * so old bookings keep their type. It fails while the type still has rooms: remove those first.
 */
export const remove = callsCore(PERMISSIONS.propertyManage)
  .use(ofRecord('roomType'))
  .route({
    summary:
      'Delete a never-used room type, or make one with history inactive; fails while it has rooms',
  })
  .input(Within.extend({ id: Id }))
  .output(z.object({ id: z.string(), deleted: z.boolean() }))
  .handler(async ({ input, context: { member } }) => {
    const result = await withOrg(member.orgId, async (tx) => {
      await lockRoomTypes(tx, [input.id]);

      const type = await loadRoomType(tx, input.id);

      const [room] = await tx
        .select({ number: rooms.number })
        .from(rooms)
        .where(and(eq(rooms.roomTypeId, type.id), isNull(rooms.archivedAt)))
        .limit(1);

      if (room) {
        throw fail(
          'ROOM_TYPE_HAS_ROOMS',
          `${type.name} still has rooms, room ${room.number} among them: remove them first`,
        );
      }

      const deleted = !(await hasHistory(tx, type.id));

      if (deleted) {
        await tx.delete(channelRateMaps).where(eq(channelRateMaps.roomTypeId, type.id));
        await tx.delete(channelRoomMaps).where(eq(channelRoomMaps.roomTypeId, type.id));
        await removeNotesOf(
          tx,
          'rate_restriction',
          tx
            .select({ id: rateRestrictions.id })
            .from(rateRestrictions)
            .where(eq(rateRestrictions.roomTypeId, type.id)),
        );
        await tx.delete(rateRestrictions).where(eq(rateRestrictions.roomTypeId, type.id));
        await tx.delete(rates).where(eq(rates.roomTypeId, type.id));
        await tx.delete(roomTypes).where(eq(roomTypes.id, type.id));
        await removeNotesOf(tx, 'room_type', [type.id]);
      } else if (type.status !== 'inactive') {
        await tx.update(roomTypes).set({ status: 'inactive' }).where(eq(roomTypes.id, type.id));
      }

      await recordAudit(tx, {
        orgId: member.orgId,
        userId: member.userId,
        action: deleted ? 'pms.room_type.deleted' : 'pms.room_type.archived',
        targetType: 'room_type',
        targetId: type.id,
        targetLabel: type.name,
      });

      return { id: type.id, deleted, productId: type.productId };
    });

    if (result.deleted && result.productId) await withdrawProduct(member.orgId, result.productId);

    return { id: result.id, deleted: result.deleted };
  });
