import { asc, sql } from 'drizzle-orm';
import { rooms } from '#/db/schema/property.ts';

/**
 * Rooms in the order people read their numbers: the letters before the number, then the number
 * itself, so 9 comes before 10 and D2 before D10. Plain text order put 10, 11 and 12 before 9.
 */
export const byRoomNumber = () => [
  asc(sql`substring(${rooms.number} from '^\\D*')`),
  asc(sql`nullif(substring(${rooms.number} from '\\d+'), '')::numeric`),
  asc(rooms.number),
];
