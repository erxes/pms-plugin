import type { PluginMember } from '@erxes/plugin-sdk';
import { count } from 'drizzle-orm';
import { lockKey, type Tx } from '#/db/client.ts';
import { properties, rooms, roomTypes } from '#/db/schema/property.ts';
import { ratePlans } from '#/db/schema/rates.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { fail } from '#/lib/errors.ts';

/**
 * How many of each record a tier holds, and the tier to buy for more. Free (erxes.io) holds a
 * few of each; Starter (new.erxes.io) holds one property; Plus and Pro hold any number.
 */
const LIMITS = {
  property: { table: properties, free: 1, starter: 1, more: 'plus' },
  room_type: { table: roomTypes, free: 5, more: 'starter' },
  room: { table: rooms, free: 5, more: 'starter' },
  rate_plan: { table: ratePlans, free: 5, more: 'starter' },
  reservation: { table: reservations, free: 5, more: 'starter' },
} as const;

type Limited = keyof typeof LIMITS;

/** What `tier` holds of `record`; an organisation with no tier is on Starter. */
const maxOf = (record: Limited, tier: PluginMember['tier']) => {
  const limit: { free?: number; starter?: number } = LIMITS[record];

  if (tier === 'free') return limit.free;

  if (tier === 'starter' || tier === null) return limit.starter;

  return undefined;
};

/**
 * Refuses adding `adding` records of `record` past what the organisation's tier holds. Every
 * one it has counts, archived and cancelled ones too. The lock counts two adds at once in turn.
 */
export const assertPlanRoom = async (tx: Tx, member: PluginMember, record: Limited, adding = 1) => {
  if (!member.saas) return;

  const max = maxOf(record, member.tier);

  if (max === undefined) return;

  await lockKey(tx, member.orgId, `plan-limit:${record}`);

  const [row] = await tx.select({ total: count() }).from(LIMITS[record].table);

  if ((row?.total ?? 0) + adding > max) {
    const tier = LIMITS[record].more;

    throw fail('PLAN_LIMIT', `Your plan holds ${max} of these: buy ${tier} to add more`, {
      record,
      max,
      tier,
    });
  }
};
