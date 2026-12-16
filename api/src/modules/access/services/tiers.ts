import type { PluginMember } from '@erxes/plugin-sdk';
import { type Permission, PERMISSIONS } from '#/core.ts';

/**
 * Core's names for the marketplace's tiers: `free` (erxes.io) and `starter` (new.erxes.io) are
 * Starter, then Plus and Pro.
 */
type Tier = NonNullable<PluginMember['tier']>;

/** The tiers above Starter, by their marketplace names. */
export const HIGHER_TIERS = { plus: 'Plus', pro: 'Pro' } as const;

type PaidTier = keyof typeof HIGHER_TIERS;

const RANK: Record<Tier, number> = { free: 0, starter: 0, plus: 1, pro: 2 };

const P = PERMISSIONS;

/**
 * The lowest erxes.io tier each paid permission needs. Everything else (properties, rooms,
 * rates, reservations, stays, guests, folios, payments, settings, MTO) comes with every tier.
 */
const NEEDS: Partial<Record<Permission, PaidTier>> = {
  [P.housekeepingView]: 'plus',
  [P.housekeepingManage]: 'plus',
  [P.housekeepingWork]: 'plus',
  [P.housekeepingInspect]: 'plus',
  [P.maintenanceView]: 'plus',
  [P.maintenanceManage]: 'plus',
  [P.maintenanceWork]: 'plus',
  [P.maintenanceClose]: 'plus',
  [P.serviceView]: 'plus',
  [P.serviceManage]: 'plus',
  [P.serviceWork]: 'plus',
  [P.reportView]: 'plus',
  [P.channelView]: 'pro',
  [P.channelManage]: 'pro',
  [P.outletManage]: 'pro',
  [P.hallManage]: 'pro',
  [P.checkView]: 'pro',
  [P.checkWork]: 'pro',
  [P.checkDiscount]: 'pro',
  [P.kitchenWork]: 'pro',
  [P.tableBookingView]: 'pro',
  [P.tableBookingManage]: 'pro',
};

const isPermission = (action: string): action is Permission =>
  Object.values<string>(PERMISSIONS).includes(action);

/**
 * The tier `action` needs that the member's organisation has not bought, or null when its plan
 * covers it. Self-hosted installations are never limited; a SaaS one with no tier is on Starter.
 */
export const tierMissing = (member: PluginMember, action: string): PaidTier | null => {
  if (!member.saas || !isPermission(action)) return null;

  const needed = NEEDS[action];

  if (!needed) return null;

  return RANK[member.tier ?? 'free'] >= RANK[needed] ? null : needed;
};

/** The member as their plan limits them: `can` refuses what their tier does not include. */
export const withinPlan = (member: PluginMember): PluginMember => ({
  ...member,
  can: (action) => member.can(action) && !tierMissing(member, action),
});
