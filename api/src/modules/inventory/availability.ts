import { and, asc, eq, getTableColumns, gt, inArray, isNull, lt, or } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { roomBlocks, roomTypes } from '#/db/schema/property.ts';
import { fail, found } from '#/lib/errors.ts';
import { lastCheckOut, nightsOfProperty, reservationsInRoom } from './queries/availability.ts';
import type { RoomsLeft, RoomTypeWanted, RoomWanted } from './types/availability.ts';

const { orgId, syncedAt, ...typeColumns } = getTableColumns(roomTypes);

export type RoomTypeRow = Omit<typeof roomTypes.$inferSelect, 'orgId' | 'syncedAt'>;

export const roomTypeColumns = typeColumns;

export const lockRoomTypes = async (tx: Tx, ids: (string | null | undefined)[]) => {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];

  if (!wanted.length) return [];

  return tx
    .select(typeColumns)
    .from(roomTypes)
    .where(inArray(roomTypes.id, wanted))
    .orderBy(asc(roomTypes.id))
    .for('update');
};

export const lockRoomType = async (tx: Tx, id: string) =>
  found((await lockRoomTypes(tx, [id]))[0], 'room_type');

const onNights = (nights: string[]) =>
  `${nights[0]}${nights.length > 1 ? ` and ${nights.length - 1} more nights` : ''}`;

export const assertAvailable = async (tx: Tx, wanted: RoomTypeWanted) => {
  const nights = await nightsOfProperty(tx, {
    propertyId: wanted.propertyId,
    from: wanted.checkIn,
    to: wanted.checkOut,
    roomTypeIds: [wanted.roomType.id],
    exceptReservationId: wanted.exceptReservationId,
    exceptHoldId: wanted.exceptHoldId,
  });

  const full = nights.filter((night) => night.available < 1).map((night) => night.night);

  if (full.length) {
    throw fail('NO_AVAILABILITY', `No ${wanted.roomType.name} room is free on ${onNights(full)}`, {
      nights: full,
    });
  }
};

export const assertNotOversold = async (tx: Tx, left: RoomsLeft) => {
  const last = await lastCheckOut(tx, left.propertyId);
  const to = left.to === null || (last !== null && last < left.to) ? last : left.to;

  if (to === null || to <= left.from) return;

  const nights = await nightsOfProperty(tx, {
    propertyId: left.propertyId,
    from: left.from,
    to,
    roomTypeIds: [left.roomType.id],
  });

  const short = nights.filter((night) => night.available < 0).map((night) => night.night);

  if (short.length) {
    throw fail(
      'NO_AVAILABILITY',
      `Bookings need every ${left.roomType.name} room on ${onNights(short)}`,
      { nights: short },
    );
  }
};

export const assertRoomFree = async (tx: Tx, wanted: RoomWanted) => {
  const { room } = wanted;

  if (!room.sellable) throw fail('ROOM_BLOCKED', `Room ${room.number} is not sold`);

  const [taken] = await reservationsInRoom(tx, wanted);

  if (taken) {
    throw fail('ROOM_TAKEN', `Room ${room.number} is taken by ${taken.number} on those nights`, {
      reservationId: taken.id,
      number: taken.number,
    });
  }

  const [block] = await tx
    .select({ kind: roomBlocks.kind, fromDate: roomBlocks.fromDate })
    .from(roomBlocks)
    .where(
      and(
        eq(roomBlocks.roomId, room.id),
        isNull(roomBlocks.releasedAt),
        lt(roomBlocks.fromDate, wanted.checkOut),
        or(isNull(roomBlocks.toDate), gt(roomBlocks.toDate, wanted.checkIn)),
      ),
    );

  if (block) {
    throw fail('ROOM_BLOCKED', `Room ${room.number} is out of order from ${block.fromDate}`);
  }
};
