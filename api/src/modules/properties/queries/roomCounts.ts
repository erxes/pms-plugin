import { type SQL, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { rooms } from '#/db/schema/property.ts';

/**
 * Rooms per owner (property or room type) in one grouped read of `pms_rooms`: every room not
 * archived, and the ones for sale. Left join it on `ownerId` and select `countsOf` it.
 */
export const roomCountsBy = (
  tx: Tx,
  owner: typeof rooms.propertyId | typeof rooms.roomTypeId,
  where?: SQL,
) =>
  tx
    .select({
      ownerId: owner,
      rooms: sql<number>`count(*) filter (where ${rooms.archivedAt} is null)::int`.as('rooms'),
      sellableRooms: sql<number>`count(*) filter (where ${rooms.sellable})::int`.as(
        'sellable_rooms',
      ),
    })
    .from(rooms)
    .where(where)
    .groupBy(owner)
    .as('room_counts');

/** The counts an owner without rooms reads as 0. */
export const countsOf = (counts: ReturnType<typeof roomCountsBy>) => ({
  rooms: sql<number>`coalesce(${counts.rooms}, 0)`,
  sellableRooms: sql<number>`coalesce(${counts.sellableRooms}, 0)`,
});
