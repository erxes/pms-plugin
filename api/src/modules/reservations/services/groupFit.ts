import { inArray } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { rooms as roomTable, roomTypes } from '#/db/schema/property.ts';
import { fail } from '#/lib/errors.ts';
import { nightsOfProperty } from '#/modules/inventory/queries/availability.ts';

export interface GroupNeed {
  propertyId: string;
  checkIn: string;
  checkOut: string;
  /** The rows that do not keep a room now. */
  rooms: { roomTypeId: string; roomId: string | null }[];
}

/** How many rooms of each type the rows need; an assigned room counts under its own type. */
const neededByType = async (tx: Tx, rows: GroupNeed['rooms']) => {
  const named = rows.flatMap(({ roomId }) => (roomId ? [roomId] : []));

  const assigned = named.length
    ? await tx
        .select({ id: roomTable.id, roomTypeId: roomTable.roomTypeId })
        .from(roomTable)
        .where(inArray(roomTable.id, named))
    : [];

  const needed = new Map<string, number>();

  for (const row of rows) {
    const type = assigned.find((room) => room.id === row.roomId)?.roomTypeId ?? row.roomTypeId;
    needed.set(type, (needed.get(type) ?? 0) + 1);
  }

  return needed;
};

/**
 * Refuse a group that cannot get every room it still needs, naming each short room type with its
 * first short night. Callers hold the room-type locks, so the counts cannot change under them.
 */
export const assertGroupFits = async (tx: Tx, group: GroupNeed) => {
  if (!group.rooms.length) return;

  const needed = await neededByType(tx, group.rooms);
  const roomTypeIds = [...needed.keys()];

  const nights = await nightsOfProperty(tx, {
    propertyId: group.propertyId,
    from: group.checkIn,
    to: group.checkOut,
    roomTypeIds,
  });

  const names = await tx
    .select({ id: roomTypes.id, name: roomTypes.name })
    .from(roomTypes)
    .where(inArray(roomTypes.id, roomTypeIds));

  const shortages = roomTypeIds.flatMap((roomTypeId) => {
    const need = needed.get(roomTypeId) ?? 0;

    const short = nights.find((night) => night.roomTypeId === roomTypeId && night.available < need);

    if (!short) return [];

    return [
      {
        roomTypeId,
        roomTypeName: names.find((type) => type.id === roomTypeId)?.name ?? '',
        night: short.night,
        needed: need,
        available: Math.max(short.available, 0),
      },
    ];
  });

  const [first] = shortages;

  if (first) {
    throw fail(
      'GROUP_SHORT',
      `Only ${first.available} ${first.roomTypeName} rooms are free on ${first.night}; ` +
        `the group needs ${first.needed}. Nothing was booked.`,
      { shortages },
    );
  }
};
