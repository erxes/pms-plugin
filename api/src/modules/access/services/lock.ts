import type { PluginMember } from '@erxes/plugin-sdk';
import { isMtoMember } from '#/modules/mto/services/membership.ts';

/**
 * Whether everything but MTO is locked: a SaaS organisation on Free or Starter whose MTO
 * membership is not active. An active membership or a paid tier opens it; self-hosted is never locked.
 */
export const isLocked = async (member: PluginMember) =>
  member.saas &&
  [null, 'free', 'starter'].includes(member.tier) &&
  !(await isMtoMember(member.orgId));
