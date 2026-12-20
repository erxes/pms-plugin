import { type SQL, sql } from 'drizzle-orm';

/** How many rooms `owner` matches: every room not archived, and the ones for sale. */
export const roomCounts = (owner: SQL) => ({
  rooms: sql<number>`(select count(*)::int from pms_rooms r where ${owner} and r.archived_at is null)`,
  sellableRooms: sql<number>`(select count(*)::int from pms_rooms r where ${owner} and r.sellable)`,
});
