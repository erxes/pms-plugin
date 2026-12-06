import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { rooms } from '#/db/schema/property.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { dayIn } from '#/lib/dates.ts';
import { fail, found } from '#/lib/errors.ts';
import { Id } from '#/lib/validation.ts';
import { lockRoomTypes } from '#/modules/inventory/availability.ts';
import { reservationColumns } from '../models/model.ts';

export const GroupRef = z.object({ propertyId: Id, groupId: Id });

export const inGroup = (group: z.infer<typeof GroupRef>) =>
  and(eq(reservations.propertyId, group.propertyId), eq(reservations.groupId, group.groupId));

export const lockGroup = async (tx: Tx, group: z.infer<typeof GroupRef>) => {
  const members = await tx
    .select(reservationColumns)
    .from(reservations)
    .where(inGroup(group))
    .orderBy(asc(reservations.id))
    .for('update');

  found(members[0], 'reservation');

  return members;
};

/** The room type each assigned room belongs to, by room id. */
export const typesOfRooms = async (tx: Tx, propertyId: string, roomIds: (string | null)[]) => {
  const named = roomIds.flatMap((roomId) => (roomId ? [roomId] : []));

  const assigned = named.length
    ? await tx
        .select({ id: rooms.id, roomTypeId: rooms.roomTypeId })
        .from(rooms)
        .where(and(eq(rooms.propertyId, propertyId), inArray(rooms.id, named)))
    : [];

  return new Map(assigned.map((room) => [room.id, room.roomTypeId]));
};

/**
 * Lock all booked and assigned room types of the property together before checking the first
 * allocation. Another property's room or room type is left unlocked for the checks to refuse.
 */
export const lockGroupInventory = async (
  tx: Tx,
  propertyId: string,
  allocations: { roomTypeId: string; roomId: string | null }[],
) => {
  const assigned = await typesOfRooms(
    tx,
    propertyId,
    allocations.map(({ roomId }) => roomId),
  );

  await lockRoomTypes(
    tx,
    [...allocations.map(({ roomTypeId }) => roomTypeId), ...assigned.values()],
    propertyId,
  );
};

/**
 * The hold deadline, refused unless it falls between now and the end of the earliest check-out
 * day in the property's time.
 */
export const holdDeadline = (heldUntil: string | undefined, checkOut: string, timezone: string) => {
  const deadline = heldUntil === undefined ? null : new Date(heldUntil);

  if (!deadline || deadline.getTime() <= Date.now() || dayIn(timezone, deadline) > checkOut)
    throw fail('HOLD_DEADLINE', 'Pick a deadline between now and check-out');

  return deadline;
};
