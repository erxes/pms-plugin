import type { PluginMember } from '@erxes/plugin-sdk';
import { count } from 'drizzle-orm';
import { lockKey, type Tx } from '#/db/client.ts';
import { properties, rooms, roomTypes } from '#/db/schema/property.ts';
import { ratePlans } from '#/db/schema/rates.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { fail } from '#/lib/errors.ts';

/** How many of each record erxes.io's Free tier holds; Starter and above hold any number. */
const FREE_HOLDS = {
  property: { table: properties, max: 1 },
  room_type: { table: roomTypes, max: 5 },
  room: { table: rooms, max: 5 },
  rate_plan: { table: ratePlans, max: 5 },
  reservation: { table: reservations, max: 5 },
} as const;

/**
 * Refuses adding `adding` records of `record` past what Free holds. Every one the organisation
 * has counts, archived and cancelled ones too. The lock counts two adds at once in turn.
 */
export const assertFreeRoom = async (
  tx: Tx,
  member: PluginMember,
  record: keyof typeof FREE_HOLDS,
  adding = 1,
) => {
  if (!member.saas || member.tier !== 'free') return;

  const { table, max } = FREE_HOLDS[record];

  await lockKey(tx, member.orgId, `free-limit:${record}`);

  const [row] = await tx.select({ total: count() }).from(table);

  if ((row?.total ?? 0) + adding > max) {
    throw fail('FREE_LIMIT', `Free holds ${max} of these: buy Starter to add more`, {
      record,
      max,
    });
  }
};
