import type { PluginMember } from '@erxes/plugin-sdk';
import { core } from '#/core.ts';
import { passCoreError } from '@erxes/plugin-sdk';

/** What a member's session says of the organisation's plan. */
export type Plan = Pick<PluginMember, 'access' | 'saas' | 'bundles' | 'tier'>;

const FRESH_MS = 60_000;

const known = new Map<string, { plan: Plan; until: number }>();

/**
 * The organisation's plan, as a member's session says it for the desk: whether the plugin may
 * still change things, and on SaaS its tier and bundles. A website call carries no session, so core is
 * asked, once a minute an organisation. A plan without the plugin reads only.
 */
export const planOf = async (orgId: string): Promise<Plan> => {
  const cached = known.get(orgId);

  if (cached && cached.until > Date.now()) return cached.plan;

  const answer = await core
    .forOrg(orgId)
    .saas.pluginPlan()
    .catch((error: unknown) => {
      // Core not answering for a moment: the last answer stands, when there is one.
      if (cached) return cached.plan;

      return passCoreError('the plan')(error);
    });

  const plan: Plan = {
    access: answer.access === 'off' ? 'read_only' : answer.access,
    saas: answer.saas,
    tier: answer.tier,
    bundles: answer.bundles,
  };

  known.set(orgId, { plan, until: Date.now() + FRESH_MS });

  return plan;
};
