import { and, asc, eq, getTableColumns, inArray } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { roomTypes } from '#/db/schema/property.ts';
import { fail, found } from '#/lib/errors.ts';
import {
  blocksInRoom,
  lastCheckOut,
  nightsOfProperty,
  reservationsInRoom,
} from './queries/availability.ts';
import type { RoomsLeft, RoomTypeWanted, RoomWanted } from './types/availability.ts';

const { orgId, syncedAt, ...typeColumns } = getTableColumns(roomTypes);

export type RoomTypeRow = Omit<typeof roomTypes.$inferSelect, 'orgId' | 'syncedAt'>;

export const roomTypeColumns = typeColumns;

/** Locks room types in id order; given a property, only that property's. */
export const lockRoomTypes = async (
  tx: Tx,
  ids: (string | null | undefined)[],
  propertyId?: string,
) => {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];

  if (!wanted.length) return [];

  return tx
    .select(typeColumns)
    .from(roomTypes)
    .where(
      and(
        inArray(roomTypes.id, wanted),
        propertyId === undefined ? undefined : eq(roomTypes.propertyId, propertyId),
      ),
    )
    .orderBy(asc(roomTypes.id))
    .for('update');
};

export const lockRoomType = async (tx: Tx, id: string) =>
  found((await lockRoomTypes(tx, [id]))[0], 'room_type');

const onNights = ([first, ...rest]: string[]) => {
  if (rest.length === 0) return first;

  return `${first} and ${rest.length} more ${rest.length === 1 ? 'night' : 'nights'}`;
};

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

  if (last === null) return;

  const to = left.to !== null && left.to < last ? left.to : last;

  if (to <= left.from) return;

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

  const which = { roomId: room.id, room: room.number };

  if (!room.sellable) throw fail('ROOM_BLOCKED', `Room ${room.number} is not sold`, which);

  const [taken] = await reservationsInRoom(tx, wanted);

  if (taken) {
    throw fail('ROOM_TAKEN', `Room ${room.number} is taken by ${taken.number} on those nights`, {
      ...which,
      reservationId: taken.id,
      number: taken.number,
    });
  }

  const [block] = await blocksInRoom(tx, wanted);

  if (block) {
    throw fail('ROOM_BLOCKED', `Room ${room.number} is out of order from ${block.fromDate}`, which);
  }
};
