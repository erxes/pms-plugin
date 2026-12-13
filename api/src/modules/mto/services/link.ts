import { createSelectSchema } from 'drizzle-zod';
import { core, MTO_INTEGRATION } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { mtoLinks } from '#/db/schema/mto.ts';
import { logger } from '#/runtime/logger.ts';

export type Link = typeof mtoLinks.$inferSelect;

export type LinkChange = Partial<
  Pick<Link, 'status' | 'memberName' | 'lastHash' | 'lastPushedAt' | 'lastError'>
>;

/** The link as members see it: never the code or its vault id. */
export const MtoLink = createSelectSchema(mtoLinks).pick({
  id: true,
  memberName: true,
  status: true,
  lastPushedAt: true,
  lastError: true,
  createdAt: true,
});

const shownColumns = {
  id: mtoLinks.id,
  memberName: mtoLinks.memberName,
  status: mtoLinks.status,
  lastPushedAt: mtoLinks.lastPushedAt,
  lastError: mtoLinks.lastError,
  createdAt: mtoLinks.createdAt,
};

/** The code sealed in core's vault. Read outside a transaction. */
export const savedCode = async (orgId: string, secretId: string) =>
  (await core.forOrg(orgId).secrets.read({ id: secretId })).value;

export const readLink = async (tx: Tx) => {
  const [row] = await tx.select().from(mtoLinks);

  return row ?? null;
};

export const shownLink = async (tx: Tx) => {
  const [row] = await tx.select(shownColumns).from(mtoLinks);

  return row ?? null;
};

export const changeLink = (orgId: string, change: LinkChange) =>
  withOrg(orgId, async (tx) => {
    await tx.update(mtoLinks).set(change);
  });

/**
 * Tells core where the MTO tile stands: not set up without a code, attention while the last
 * call failed, else connected. A tile is only shown, so core not answering is logged.
 */
export const reportState = async (orgId: string) => {
  const link = await withOrg(orgId, readLink);

  const state = !link ? 'not-set-up' : link.lastError ? 'attention' : 'connected';

  await core.reportIntegration(orgId, MTO_INTEGRATION, state).catch((error: unknown) => {
    logger.warn({ err: error, orgId, state }, 'integration state not reported');
  });
};
