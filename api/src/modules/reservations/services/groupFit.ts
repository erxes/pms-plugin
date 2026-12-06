import { inArray } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { roomTypes } from '#/db/schema/property.ts';
import { nightsOf } from '#/lib/dates.ts';
import { fail } from '#/lib/errors.ts';
import { nightsOfProperty } from '#/modules/inventory/queries/availability.ts';
import type { Night } from '#/modules/inventory/types/availability.ts';
import { typesOfRooms } from './groups.ts';

type Row = { roomTypeId: string; roomId: string | null; checkIn: string; checkOut: string };

export interface GroupNeed {
  propertyId: string;
  /** The rows that do not keep a room now, each with its own dates. */
  rooms: Row[];
}

/** How many rooms each room type needs on each night; an assigned room counts under its own type. */
const neededByNight = async (tx: Tx, propertyId: string, rows: Row[]) => {
  const assigned = await typesOfRooms(
    tx,
    propertyId,
    rows.map(({ roomId }) => roomId),
  );

  const needed = new Map<string, Map<string, number>>();

  for (const row of rows) {
    const type = row.roomId ? (assigned.get(row.roomId) ?? row.roomTypeId) : row.roomTypeId;
    const byNight = needed.get(type) ?? new Map<string, number>();

    for (const night of nightsOf(row.checkIn, row.checkOut)) {
      byNight.set(night, (byNight.get(night) ?? 0) + 1);
    }

    needed.set(type, byNight);
  }

  return needed;
};

/** The first short night of each room type; nights come ordered by type, then night. */
type Needed = Awaited<ReturnType<typeof neededByNight>>;

const shortagesOf = (nights: Night[], needed: Needed, names: Map<string, string>) => {
  const neededOn = (night: Night) => needed.get(night.roomTypeId)?.get(night.night) ?? 0;
  const short = nights.filter((night) => night.available < neededOn(night));

  return short
    .filter((night, index) => short[index - 1]?.roomTypeId !== night.roomTypeId)
    .map((night) => ({
      roomTypeId: night.roomTypeId,
      roomTypeName: names.get(night.roomTypeId) ?? '',
      night: night.night,
      needed: neededOn(night),
      available: Math.max(night.available, 0),
    }));
};

const earliest = (days: string[]) => days.reduce((min, day) => (day < min ? day : min));

const latest = (days: string[]) => days.reduce((max, day) => (day > max ? day : max));

/**
 * Refuse a group that cannot get every room it still needs on each room's own nights, naming
 * each short room type with its first short night. Callers hold the room-type locks, so the
 * counts cannot change under them.
 */
export const assertGroupFits = async (tx: Tx, group: GroupNeed) => {
  if (!group.rooms.length) return;

  const needed = await neededByNight(tx, group.propertyId, group.rooms);
  const roomTypeIds = [...needed.keys()];

  const nights = await nightsOfProperty(tx, {
    propertyId: group.propertyId,
    from: earliest(group.rooms.map((row) => row.checkIn)),
    to: latest(group.rooms.map((row) => row.checkOut)),
    roomTypeIds,
  });

  const types = await tx
    .select({ id: roomTypes.id, name: roomTypes.name })
    .from(roomTypes)
    .where(inArray(roomTypes.id, roomTypeIds));

  const shortages = shortagesOf(nights, needed, new Map(types.map((type) => [type.id, type.name])));

  if (shortages.length) {
    const said = shortages.map(
      (short) =>
        `${short.roomTypeName} on ${short.night}: ${short.available} free, ${short.needed} needed`,
    );

    throw fail('GROUP_SHORT', `Not enough free rooms, so nothing was booked: ${said.join('; ')}.`, {
      shortages,
    });
  }
};
