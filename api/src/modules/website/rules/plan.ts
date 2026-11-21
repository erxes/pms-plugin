import type { PluginMember } from '@erxes/plugin-sdk';
import { core } from '#/core.ts';
import { passCoreError } from '@erxes/plugin-sdk';

type Access = PluginMember['access'];

const FRESH_MS = 60_000;

const known = new Map<string, { access: Access; until: number }>();

/**
 * Whether the organisation's plan still lets the plugin change things, as a member's session
 * says for the desk. A website call carries no session, so core is asked, once a minute an
 * organisation. A plan without the plugin reads only.
 */
export const accessOf = async (orgId: string): Promise<Access> => {
  const cached = known.get(orgId);

  if (cached && cached.until > Date.now()) return cached.access;

  const plan = await core
    .forOrg(orgId)
    .saas.pluginPlan()
    .catch((error: unknown) => {
      // Core not answering for a moment: the last answer stands, when there is one.
      if (cached) return { access: cached.access };

      return passCoreError('the plan')(error);
    });

  const access = plan.access === 'off' ? 'read_only' : plan.access;

  known.set(orgId, { access, until: Date.now() + FRESH_MS });

  return access;
};
