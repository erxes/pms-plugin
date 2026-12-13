import { passCoreError } from '@erxes/plugin-sdk';
import { asc, isNull } from 'drizzle-orm';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { mtoLinks } from '#/db/schema/mto.ts';
import { properties } from '#/db/schema/property.ts';
import { logger } from '#/runtime/logger.ts';
import { mtoCalls, untrusted } from './client.ts';
import { mtoUrlOf, trustedMto } from './code.ts';
import { readLink, reportState, savedCode } from './link.ts';
import { forgetMembership } from './membership.ts';
import { syncMto } from './sync.ts';

const NAME_MAX = 200;

/** The hotels' names, oldest first: what PMS calls the member when it connects. */
const memberNameOf = async (tx: Tx) => {
  const rows = await tx
    .select({ name: properties.name })
    .from(properties)
    .where(isNull(properties.archivedAt))
    .orderBy(asc(properties.createdAt));

  return rows
    .map(({ name }) => name)
    .join(', ')
    .slice(0, NAME_MAX);
};

const forget = (orgId: string, secretId: string, why: string) =>
  core
    .forOrg(orgId)
    .secrets.remove({ id: secretId })
    .catch((error: unknown) => {
      logger.warn({ err: error, orgId }, why);
    });

const linkAudit = (tx: Tx, orgId: string, userId: string, action: string, label: string) =>
  recordAudit(tx, {
    orgId,
    userId,
    action: `pms.mto.${action}`,
    targetType: 'settings',
    targetId: 'mto',
    targetLabel: label,
  });

/**
 * Connects the organisation with a code: the vault seals it, MTO ties it to the organisation
 * (`connect`) under its hotels' names, else `memberName`, the link keeps the vault's id, and the
 * first counts go out. A code MTO refuses throws its `MtoError` and keeps nothing; a code that
 * replaces another deletes the old one.
 */
export const connectMto = async (orgId: string, userId: string, code: string, memberName = '') => {
  if (!trustedMto(mtoUrlOf(code) ?? '')) throw untrusted();

  const name = (await withOrg(orgId, memberNameOf)) || memberName.slice(0, NAME_MAX);
  const vault = core.forOrg(orgId).secrets;
  const { id: secretId } = await vault.save({ value: code }).catch(passCoreError('the vault'));

  const answer = await mtoCalls
    .connect(code, { member: { source: 'pms', sourceOrgId: orgId, name } })
    .catch(async (error: unknown) => {
      await forget(orgId, secretId, 'refused MTO code not removed from the vault');

      throw error;
    });

  const fields = {
    secretId,
    memberName: answer.network.memberName,
    status: answer.status,
    lastHash: null,
    lastError: null,
  };

  const before = await withOrg(orgId, async (tx) => {
    const previous = await readLink(tx);

    await tx
      .insert(mtoLinks)
      .values({ ...fields, orgId, connectedBy: userId })
      .onConflictDoUpdate({ target: mtoLinks.orgId, set: { ...fields, connectedBy: userId } });
    await linkAudit(tx, orgId, userId, 'connected', answer.network.memberName);

    return previous;
  });

  if (before) await forget(orgId, before.secretId, 'replaced MTO code not removed from the vault');

  forgetMembership(orgId);

  await syncMto(orgId, { force: true });
};

/** Tells MTO the code stops working (best effort), deletes it from the vault and the link. */
export const removeMto = async (orgId: string, userId: string, secretId: string) => {
  await savedCode(orgId, secretId)
    .then((code) => mtoCalls.disconnect(code))
    .catch((error: unknown) => {
      logger.warn({ err: error, orgId }, 'MTO disconnect failed');
    });

  await forget(orgId, secretId, 'MTO code not removed from the vault');

  await withOrg(orgId, async (tx) => {
    const link = await readLink(tx);

    await tx.delete(mtoLinks);
    await linkAudit(tx, orgId, userId, 'removed', link?.memberName ?? '');
  });

  forgetMembership(orgId);

  await reportState(orgId);
};
