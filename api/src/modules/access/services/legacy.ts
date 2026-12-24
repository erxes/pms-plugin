import { eq } from 'drizzle-orm';
import { core, PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { roleCutovers, roleImports, roles, staff } from '#/db/schema/staff.ts';
import { inOrder } from '#/lib/sequence.ts';
import { isManager } from '../rules/roles.ts';
import { MEMBER_PAGE, onlyProperty } from './access.ts';

const KNOWN: ReadonlySet<string> = new Set(Object.values(PERMISSIONS));

/**
 * The `pms.*` actions core's role gave a member, as their token or core's `permission` filter
 * lists them. Paying a check took `pms.payment.manage` before it had `pms.check.pay`, so a POS
 * member who held both keeps it.
 */
const importedRights = (granted: readonly string[]) => {
  const actions = granted.filter(
    (action) => KNOWN.has(action) && action !== PERMISSIONS.propertyAll,
  );

  const paidChecks =
    actions.includes(PERMISSIONS.paymentManage) &&
    actions.includes(PERMISSIONS.checkWork) &&
    !actions.includes(PERMISSIONS.checkPay);

  return paidChecks ? [...actions, PERMISSIONS.checkPay] : actions;
};

/** Whether the member's old rights are still to be imported, read before core is asked. */
export const awaitsImport = async (tx: Tx, userId: string) => {
  const [done] = await tx
    .select({ userId: roleImports.userId })
    .from(roleImports)
    .where(eq(roleImports.userId, userId));

  if (done) return false;

  const [cutover] = await tx.select({ at: roleCutovers.at }).from(roleCutovers);

  return cutover !== undefined;
};

/** A member as core lists them: their name, core's role and when core made them. */
interface CoreUser {
  name: string;
  role: string;
  joined: string;
}

type Listed = Awaited<ReturnType<ReturnType<typeof core.forOrg>['users']['list']>>['data'][number];

const userOf = (user: Listed): CoreUser => ({
  name: user.fullName ?? user.username ?? user.id,
  role: user.role,
  joined: user.createdAt,
});

/** Who core says the member is, outside a transaction; null when core does not list them. */
export const coreUserOf = async (orgId: string, userId: string) => {
  const [user] = (await core.forOrg(orgId).users.list({ ids: userId, limit: 1 })).data;

  return user ? userOf(user) : null;
};

/**
 * Where an imported member works: every property when their core role saw every property, else
 * the property they were assigned, else the only one, as before roles moved; null for none.
 */
const importedPlace = async (tx: Tx, userId: string, granted: readonly string[]) => {
  if (granted.includes(PERMISSIONS.propertyAll)) return { propertyId: null };

  const [assigned] = await tx
    .select({ propertyId: staff.propertyId })
    .from(staff)
    .where(eq(staff.userId, userId));

  const propertyId = assigned?.propertyId ?? (await onlyProperty(tx));

  return propertyId ? { propertyId } : null;
};

/**
 * Builds, once, the PMS role of a member core made before the organisation's cutover from the
 * `pms.*` actions their core role gave them (`granted`): «<name> — шилжүүлсэн эрх», in the
 * property they worked in. The member is marked imported in the same transaction, so a second
 * import at the same time writes nothing. True when they are done: imported now or before, or
 * with nothing to import; false, and not marked, when they have rights but no place to hold them,
 * so they keep their old access and are tried again.
 */
export const importRights = (
  orgId: string,
  userId: string,
  granted: readonly string[],
  user: CoreUser,
) =>
  withOrg(orgId, async (tx) => {
    const [cutover] = await tx.select({ at: roleCutovers.at }).from(roleCutovers);

    if (!cutover) return true;

    const permissions = new Date(user.joined) < cutover.at ? importedRights(granted) : [];
    const place = permissions.length ? await importedPlace(tx, userId, granted) : undefined;

    if (place === null) return false;

    const marked = await tx
      .insert(roleImports)
      .values({ orgId, userId })
      .onConflictDoNothing()
      .returning({ userId: roleImports.userId });

    if (!marked[0] || !place) return true;

    const [role] = await tx
      .insert(roles)
      .values({ orgId, name: `${user.name} — шилжүүлсэн эрх`, permissions })
      .returning({ id: roles.id });

    await tx
      .insert(staff)
      .values({ orgId, userId, roleId: role?.id ?? null, propertyId: place.propertyId })
      .onConflictDoUpdate({
        target: [staff.orgId, staff.userId],
        set: { roleId: role?.id ?? null, propertyId: place.propertyId, updatedAt: new Date() },
      });

    return true;
  });

/** Every member core lists for `query`, page by page. */
export const everyone = async (
  orgId: string,
  query: { permission?: string; role?: string; kind?: 'member' },
) => {
  const from = async (cursor: string | undefined, found: Listed[]): Promise<Listed[]> => {
    const page = await core.forOrg(orgId).users.list({ ...query, limit: MEMBER_PAGE, cursor });
    const all = [...found, ...page.data];

    return page.pageInfo.hasNextPage && page.pageInfo.endCursor
      ? from(page.pageInfo.endCursor, all)
      : all;
  };

  return from(undefined, []);
};

/**
 * Imports the old rights of every member of the organisation core made before its cutover, so
 * none waits for their first request to be given work or notices. Each member's `pms.*` actions
 * are what core lists for each permission. Run as a job when this version is deployed; a member
 * done before is skipped, so a retry imports only the rest. How many members it imported.
 */
export const importOrgRoles = async (orgId: string) => {
  const state = await withOrg(orgId, async (tx) => {
    const [cutover] = await tx.select({ at: roleCutovers.at }).from(roleCutovers);
    const done = await tx.select({ userId: roleImports.userId }).from(roleImports);

    return cutover ? { at: cutover.at, done: new Set(done.map((row) => row.userId)) } : null;
  });

  if (!state) return 0;

  const members = (await everyone(orgId, { kind: 'member' })).filter(
    (user) =>
      !isManager(user.role) && !state.done.has(user.id) && new Date(user.createdAt) < state.at,
  );

  if (!members.length) return 0;

  const granted = new Map<string, string[]>();

  await inOrder(Object.values(PERMISSIONS), async (action) => {
    for (const holder of await everyone(orgId, { permission: action })) {
      granted.set(holder.id, [...(granted.get(holder.id) ?? []), action]);
    }
  });

  let imported = 0;

  await inOrder(members, async (user) => {
    if (await importRights(orgId, user.id, granted.get(user.id) ?? [], userOf(user))) {
      imported += 1;
    }
  });

  return imported;
};
