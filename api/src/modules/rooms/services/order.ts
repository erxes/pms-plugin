import { asc, eq, type SQL, sql } from 'drizzle-orm';
import { alias, type AnyPgColumn } from 'drizzle-orm/pg-core';
import type { Tx } from '#/db/client.ts';
import { rooms } from '#/db/schema/property.ts';

/**
 * Text in the order people read it: the letters before the number, then the number itself, so 9
 * comes before 10 and D2 before D10. Plain text order put 10, 11 and 12 before 9. Never null, so
 * the keys also compare as a row for a cursor.
 */
const naturally = (text: AnyPgColumn): SQL[] => [
  sql`substring(${text} from '^\\D*')`,
  sql`coalesce(substring(${text} from '\\d+')::numeric, -1)`,
  sql`${text}`,
];

/** Rooms by number. */
export const byRoomNumber = () => naturally(rooms.number).map((key) => asc(key));

/** Where a room is: its building, its floor, then its number, and its id to break a tie. */
const placeOf = (room: Record<'building' | 'floor' | 'number' | 'id', AnyPgColumn>) => [
  sql`${room.building}`,
  ...naturally(room.floor),
  ...naturally(room.number),
  sql`${room.id}`,
];

/** Rooms in the order a walk through the hotel meets them: building, floor, then number. */
export const byPlace = () => placeOf(rooms).map((key) => asc(key));

/** The rooms after the cursor's room in `byPlace` order: the next page of a list. */
export const afterRoom = (tx: Tx, cursor: string) => {
  const last = alias(rooms, 'last_room');
  const keys = placeOf(last);

  const cursorKeys = tx
    .select(Object.fromEntries(keys.map((key, index) => [`k${index}`, key])))
    .from(last)
    .where(eq(last.id, cursor));

  return sql`(${sql.join(placeOf(rooms), sql`, `)}) > (${cursorKeys})`;
};
