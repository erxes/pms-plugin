import { and, eq, gt, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { rooms, roomTypes } from '#/db/schema/property.ts';
import { holds, reservations } from '#/db/schema/reservations.ts';
import type { NightsQuery } from '../types/availability.ts';
import { heldUntilDay } from './availability.ts';

/** Use the same rooms, bookings and live holds for the chart and its room type picker. */
export const calendarFilters = (tx: Tx, range: Pick<NightsQuery, 'propertyId' | 'from' | 'to'>) => {
  const room = and(eq(rooms.propertyId, range.propertyId), isNull(rooms.archivedAt));

  const booking = and(
    eq(reservations.propertyId, range.propertyId),
    isNull(reservations.archivedAt),
    lt(reservations.checkIn, range.to),
    // A guest still in house after check-out keeps the room tonight, so the chart shows them.
    gt(heldUntilDay, range.from),
    inArray(reservations.status, ['pending', 'confirmed', 'checked_in', 'checked_out']),
  );

  const hold = and(
    eq(holds.propertyId, range.propertyId),
    eq(holds.status, 'active'),
    gt(holds.expiresAt, sql`now()`),
    lt(holds.checkIn, range.to),
    gt(holds.checkOut, range.from),
  );

  const roomType = and(
    eq(roomTypes.propertyId, range.propertyId),
    or(
      eq(roomTypes.status, 'active'),
      inArray(roomTypes.id, tx.select({ id: rooms.roomTypeId }).from(rooms).where(room)),
      inArray(
        roomTypes.id,
        tx.select({ id: reservations.roomTypeId }).from(reservations).where(booking),
      ),
      inArray(roomTypes.id, tx.select({ id: holds.roomTypeId }).from(holds).where(hold)),
    ),
  );

  return { roomType, room, booking, hold };
};
