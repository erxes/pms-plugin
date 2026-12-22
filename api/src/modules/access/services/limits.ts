import type { PluginMember } from '@erxes/plugin-sdk';
import { count } from 'drizzle-orm';
import { lockKey, type Tx } from '#/db/client.ts';
import { properties, rooms, roomTypes } from '#/db/schema/property.ts';
import { ratePlans } from '#/db/schema/rates.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { fail } from '#/lib/errors.ts';

/** The most a tier holds of a record, and the tier to buy for more. */
type Cap = { max: number; more: 'starter' | 'plus' | 'pro' };

/**
 * What each tier holds. Free (erxes.io) holds a few of each; Starter (new.erxes.io) one property;
 * Plus five properties; a tier not named here, and Pro, hold any number.
 */
const LIMITS = {
  property: {
    table: properties,
    free: { max: 1, more: 'plus' },
    starter: { max: 1, more: 'plus' },
    plus: { max: 5, more: 'pro' },
  },
  room_type: { table: roomTypes, free: { max: 3, more: 'starter' } },
  room: { table: rooms, free: { max: 3, more: 'starter' } },
  rate_plan: { table: ratePlans, free: { max: 3, more: 'starter' } },
  reservation: { table: reservations, free: { max: 3, more: 'starter' } },
} as const;

type Limited = keyof typeof LIMITS;

const TIER_NAMES = { free: 'Free', starter: 'Starter', plus: 'Plus', pro: 'Pro' } as const;

/** A tier that holds a limited number of some record; an organisation with no tier is on Starter. */
type Capped = 'free' | 'starter' | 'plus';

const cappedTier = (tier: PluginMember['tier']): Capped | undefined =>
  tier === 'pro' ? undefined : (tier ?? 'starter');

/**
 * Refuses adding `adding` records of `record` past what the organisation's tier holds. Every
 * one it has counts, archived and cancelled ones too. The lock counts two adds at once in turn.
 */
export const assertPlanRoom = async (tx: Tx, member: PluginMember, record: Limited, adding = 1) => {
  if (!member.saas) return;

  const current = cappedTier(member.tier);
  const caps: Partial<Record<Capped, Cap>> = LIMITS[record];
  const cap = current && caps[current];

  if (!current || !cap) return;

  const { max, more: tier } = cap;

  await lockKey(tx, member.orgId, `plan-limit:${record}`);

  const [row] = await tx.select({ total: count() }).from(LIMITS[record].table);

  if ((row?.total ?? 0) + adding > max) {
    throw fail(
      'PLAN_LIMIT',
      `Your ${TIER_NAMES[current]} plan holds ${max} of these: buy ${TIER_NAMES[tier]} to add more`,
      { record, max, tier, current },
    );
  }
};
