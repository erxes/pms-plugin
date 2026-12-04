import { ZodError } from 'zod';
import { core } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { logger } from '#/runtime/logger.ts';
import { Stats } from '../models/protocol.ts';
import { monthlyTourists, statsHash } from '../queries/stats.ts';
import { mtoCalls } from './client.ts';
import { changeLink, type Link, type LinkChange, readLink, reportState } from './link.ts';

const messageOf = (error: unknown) => {
  if (error instanceof ZodError) {
    const [issue] = error.issues;

    return `The counts do not fit MTO's protocol: ${issue?.path.join('.') ?? ''} ${issue?.message ?? ''}`.trim();
  }

  return error instanceof Error ? error.message : String(error);
};

/** The code sealed in core's vault. Read outside a transaction. */
export const savedCode = async (orgId: string, secretId: string) =>
  (await core.forOrg(orgId).secrets.read({ id: secretId })).value;

/** Asks MTO where the link stands, when the counts have not changed since the last push. */
const refreshed = async (code: string): Promise<LinkChange> => {
  const answer = await mtoCalls.status(code);

  return { status: answer.status, memberName: answer.network.memberName, lastError: null };
};

const pushed = async (orgId: string, link: Link, force: boolean): Promise<LinkChange> => {
  const code = await savedCode(orgId, link.secretId);
  const sentAt = new Date();

  const months = await withOrg(orgId, (tx) =>
    monthlyTourists(tx, sentAt.toISOString().slice(0, 10)),
  );

  const hash = statsHash(months);

  if (!force && hash === link.lastHash) return refreshed(code);

  const answer = await mtoCalls.putStats(
    code,
    Stats.parse({ sentAt: sentAt.toISOString(), months }),
  );

  return { status: answer.status, lastHash: hash, lastPushedAt: sentAt, lastError: null };
};

/**
 * Sends MTO the tourists of the last 13 months, when they changed since the last push or with
 * `force`; otherwise asks MTO where the link stands. A failure is kept as `lastError`, which
 * puts the tile in attention, and never thrown. Returns 1 when it sent the counts.
 */
export const syncMto = async (orgId: string, { force = false } = {}) => {
  const link = await withOrg(orgId, readLink);

  if (!link) return 0;

  const change = await pushed(orgId, link, force).catch((error: unknown): LinkChange => {
    logger.warn({ err: error, orgId }, 'MTO push failed');

    return { lastError: messageOf(error) };
  });

  await changeLink(orgId, change);
  await reportState(orgId);

  return change.lastPushedAt ? 1 : 0;
};
