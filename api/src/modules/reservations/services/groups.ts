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

/** Lock all booked and assigned room types together before checking the first allocation. */
export const lockGroupInventory = async (
  tx: Tx,
  allocations: { roomTypeId: string; roomId: string | null }[],
) => {
  const named = allocations.flatMap(({ roomId }) => (roomId ? [roomId] : []));

  const assigned = await tx
    .select({ roomTypeId: rooms.roomTypeId })
    .from(rooms)
    .where(inArray(rooms.id, named));

  await lockRoomTypes(
    tx,
    [...allocations, ...assigned].map(({ roomTypeId }) => roomTypeId),
  );
};

/** The hold deadline, refused unless it falls between now and check-out day in the property's time. */
export const holdDeadline = (heldUntil: string | undefined, checkOut: string, timezone: string) => {
  const deadline = heldUntil === undefined ? null : new Date(heldUntil);

  if (!deadline || deadline.getTime() <= Date.now() || dayIn(timezone, deadline) > checkOut)
    throw fail('HOLD_DEADLINE', 'Pick a deadline between now and check-out');

  return deadline;
};
