import { inArray } from 'drizzle-orm';
import { core, type Permission, PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { roleCutovers, roleImports, staff } from '#/db/schema/staff.ts';
import { onlyProperty } from './workplace.ts';

/** Of `userIds`, who has no PMS role and is not marked imported, and where each works. */
const waitingOf = (orgId: string, userIds: string[]) =>
  withOrg(orgId, async (tx) => {
    const [cutover] = await tx.select({ at: roleCutovers.at }).from(roleCutovers);

    if (!cutover) return null;

    const done = await tx
      .select({ userId: roleImports.userId })
      .from(roleImports)
      .where(inArray(roleImports.userId, userIds));

    const rows = await tx
      .select({ userId: staff.userId, roleId: staff.roleId, propertyId: staff.propertyId })
      .from(staff)
      .where(inArray(staff.userId, userIds));

    const settled = new Set([...done, ...rows.filter((row) => row.roleId)].map((r) => r.userId));
    const waiting = userIds.filter((userId) => !settled.has(userId));

    if (!waiting.length) return null;

    const assigned = new Map(rows.map((row) => [row.userId, row.propertyId]));
    const only = await onlyProperty(tx);

    return {
      at: cutover.at,
      places: waiting.map((userId) => ({ userId, workplace: assigned.get(userId) ?? only })),
    };
  });

/**
 * The rights of those of `userIds` (at most a page) still waiting for their import, by the rule
 * from before roles moved, so none misses a notice or work meanwhile: `propertyId` null when
 * core's role saw every property, else where they work, and `permission` when core's role grants
 * it. Asks core only while someone waits.
 */
export const pendingStaffOf = async (orgId: string, userIds: string[], permission?: Permission) => {
  const waiting = await waitingOf(orgId, userIds);

  if (!waiting) return [];

  const ids = waiting.places.map((place) => place.userId).join(',');
  const { users } = core.forOrg(orgId);
  const limit = waiting.places.length;

  const [listed, everywhere, holders] = await Promise.all([
    users.list({ ids, limit }),
    users.list({ ids, limit, permission: PERMISSIONS.propertyAll }),
    permission ? users.list({ ids, limit, permission }) : undefined,
  ]);

  const before = new Set(
    listed.data.filter((user) => new Date(user.createdAt) < waiting.at).map((user) => user.id),
  );

  const all = new Set(everywhere.data.map((user) => user.id));
  const holding = new Set(holders?.data.map((user) => user.id));

  return waiting.places
    .filter(({ userId, workplace }) => before.has(userId) && (all.has(userId) || workplace))
    .map(({ userId, workplace }) => ({
      userId,
      propertyId: all.has(userId) ? null : workplace,
      permissions: permission && holding.has(userId) ? [permission] : [],
    }));
};
