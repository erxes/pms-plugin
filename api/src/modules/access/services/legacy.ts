import { eq } from 'drizzle-orm';
import { core, PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { roleCutovers, roleImports, roles, staff } from '#/db/schema/staff.ts';
import { inOrder } from '#/lib/sequence.ts';
import { isManager } from '../rules/roles.ts';
import { MEMBER_PAGE } from './access.ts';
import { workplaceOf } from './workplace.ts';

const KNOWN: ReadonlySet<string> = new Set(Object.values(PERMISSIONS));

/**
 * Rights given before paying a check had `pms.check.pay`: it took `pms.payment.manage` with
 * `pms.check.work`, so who held both keeps it.
 */
export const withCheckPay = (actions: string[]) => {
  const paidChecks =
    actions.includes(PERMISSIONS.paymentManage) &&
    actions.includes(PERMISSIONS.checkWork) &&
    !actions.includes(PERMISSIONS.checkPay);

  return paidChecks ? [...actions, PERMISSIONS.checkPay] : actions;
};

/**
 * The `pms.*` actions core's role gave a member, as their token or core's `permission` filter
 * lists them.
 */
const importedRights = (granted: readonly string[]) =>
  withCheckPay(granted.filter((action) => KNOWN.has(action) && action !== PERMISSIONS.propertyAll));

/**
 * Marks the member imported, so neither the job nor their next request reads core's rights for
 * them again. False when they were marked before.
 */
export const markImported = async (tx: Tx, orgId: string, userId: string) => {
  const marked = await tx
    .insert(roleImports)
    .values({ orgId, userId })
    .onConflictDoNothing()
    .returning({ userId: roleImports.userId });

  return marked.length > 0;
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

  const propertyId = await workplaceOf(tx, userId);

  return propertyId ? { propertyId } : null;
};

/** Makes the PMS role that holds a member's old rights: «<name> — шилжүүлсэн эрх». Its id. */
export const importedRole = async (tx: Tx, orgId: string, name: string, permissions: string[]) => {
  const [role] = await tx
    .insert(roles)
    .values({ orgId, name: `${name} — шилжүүлсэн эрх`, permissions })
    .returning({ id: roles.id });

  return role?.id ?? null;
};

/**
 * Builds, once, the PMS role of a member core made before the organisation's cutover from the
 * `pms.*` actions their core role gave them (`granted`), in the property they worked in. A role
 * PMS gave them already is left. The member is marked imported in the same transaction, so a
 * second import at the same time writes nothing. True when they are done: imported now or before,
 * or with nothing to import; false, and not marked, when their rights have no place to be held or
 * are not known (`granted` null, an agent's token), so they keep their old access.
 */
export const importRights = (
  orgId: string,
  userId: string,
  granted: readonly string[] | null,
  user: CoreUser,
) =>
  withOrg(orgId, async (tx) => {
    const [cutover] = await tx.select({ at: roleCutovers.at }).from(roleCutovers);

    if (!cutover) return true;

    const migrated = new Date(user.joined) < cutover.at;

    if (migrated && !granted) return false;

    const permissions = migrated && granted ? importedRights(granted) : [];
    const place = permissions.length ? await importedPlace(tx, userId, granted ?? []) : undefined;

    if (place === null) return false;

    // Marked before the row is read: an owner's assignment at the same time marks first too.
    if (!(await markImported(tx, orgId, userId)) || !place) return true;

    const [current] = await tx
      .select({ roleId: staff.roleId })
      .from(staff)
      .where(eq(staff.userId, userId))
      .for('update');

    if (current?.roleId) return true;

    const roleId = await importedRole(tx, orgId, user.name, permissions);

    await tx
      .insert(staff)
      .values({ orgId, userId, roleId, propertyId: place.propertyId })
      .onConflictDoUpdate({
        target: [staff.orgId, staff.userId],
        set: { roleId, propertyId: place.propertyId, updatedAt: new Date() },
      });

    return true;
  });

/** Every member core lists for `query`, page by page. */
export const everyone = async (
  orgId: string,
  query: { ids?: string; permission?: string; role?: string; kind?: 'member' },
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

/** The `pms.*` actions core's roles grant the members of the organisation (`ids`, or all). */
const grantedIn = async (orgId: string, ids?: string) => {
  const granted = new Map<string, string[]>();

  await inOrder(Object.values(PERMISSIONS), async (action) => {
    for (const holder of await everyone(orgId, { ids, permission: action })) {
      granted.set(holder.id, [...(granted.get(holder.id) ?? []), action]);
    }
  });

  return granted;
};

/** The old rights of a member still waiting for their import, asked of core; none for others. */
export const oldRightsOf = async (orgId: string, userId: string, user: CoreUser) => {
  const cutover = await withOrg(orgId, async (tx) =>
    (await awaitsImport(tx, userId))
      ? (await tx.select({ at: roleCutovers.at }).from(roleCutovers))[0]
      : undefined,
  );

  if (!cutover || isManager(user.role) || new Date(user.joined) >= cutover.at) return [];

  return importedRights((await grantedIn(orgId, userId)).get(userId) ?? []);
};

/**
 * The members core made before the organisation's cutover who are not imported yet: they work on
 * their old core rights. Once the job has run, those are the members whose rights have no place.
 */
export const waitingMembers = async (orgId: string) => {
  const state = await withOrg(orgId, async (tx) => {
    const [cutover] = await tx.select({ at: roleCutovers.at }).from(roleCutovers);
    const done = await tx.select({ userId: roleImports.userId }).from(roleImports);

    return cutover ? { at: cutover.at, done: new Set(done.map((row) => row.userId)) } : null;
  });

  if (!state) return [];

  return (await everyone(orgId, { kind: 'member' })).filter(
    (user) =>
      !isManager(user.role) && !state.done.has(user.id) && new Date(user.createdAt) < state.at,
  );
};

/**
 * Imports the old rights of every member of the organisation core made before its cutover, so
 * none waits for their first request. Each member's `pms.*` actions are what core lists for each
 * permission. Run as a job when this version is deployed, and daily; a member done before is skipped, so a retry imports only the rest. How many members it imported.
 */
export const importOrgRoles = async (orgId: string) => {
  const members = await waitingMembers(orgId);

  if (!members.length) return 0;

  const granted = await grantedIn(orgId);
  let imported = 0;

  await inOrder(members, async (user) => {
    if (await importRights(orgId, user.id, granted.get(user.id) ?? [], userOf(user))) {
      imported += 1;
    }
  });

  return imported;
};
