import { withOrg } from '#/db/client.ts';
import { logger } from '#/runtime/logger.ts';
import { MtoError, mtoCalls } from './client.ts';
import { readLink, savedCode } from './link.ts';

const FRESH_MS = 5 * 60_000;

const known = new Map<string, { active: boolean; until: number }>();

const asking = new Map<string, Promise<boolean>>();

export const rememberMembership = (orgId: string, active: boolean) => {
  known.set(orgId, { active, until: Date.now() + FRESH_MS });
};

export const forgetMembership = (orgId: string) => {
  known.delete(orgId);
};

/** MTO not answering, as opposed to MTO answering that the code or the company is refused. */
const unreachable = (error: unknown) =>
  !(error instanceof MtoError) || error.code === 'UNREACHABLE' || error.code.startsWith('HTTP_5');

const ask = async (orgId: string) => {
  const link = await withOrg(orgId, readLink);

  if (!link) {
    forgetMembership(orgId);

    return false;
  }

  try {
    const { active } = await mtoCalls.membership(await savedCode(orgId, link.secretId));

    rememberMembership(orgId, active);

    return active;
  } catch (error) {
    logger.warn({ err: error, orgId }, 'MTO membership check failed');

    // MTO not answering for a moment: the last answer stands, when there is one.
    const active = unreachable(error) && (known.get(orgId)?.active ?? false);

    rememberMembership(orgId, active);

    return active;
  }
};

/**
 * Whether the organisation's MTO membership is active, as MTO said in the last five minutes.
 * With no MTO code it is not.
 */
export const isMtoMember = async (orgId: string) => {
  const cached = known.get(orgId);

  if (cached && cached.until > Date.now()) return cached.active;

  const pending = asking.get(orgId) ?? ask(orgId).finally(() => asking.delete(orgId));

  asking.set(orgId, pending);

  return pending;
};
