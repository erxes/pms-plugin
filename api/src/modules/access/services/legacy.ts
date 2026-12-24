import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { core, type Permission, PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { properties } from '#/db/schema/property.ts';
import { roleCutovers, roleImports, roles, staff } from '#/db/schema/staff.ts';

const KNOWN: ReadonlySet<string> = new Set(Object.values(PERMISSIONS));

const isPermission = (action: string): action is Permission => KNOWN.has(action);

/**
 * The `pms.*` actions core's role gave the member, as their token carries them. Paying a check
 * took `pms.payment.manage` before it had `pms.check.pay`, so a POS member who held both keeps it.
 */
const tokenRights = (member: PluginMember) => {
  const actions = member.permissions
    .filter(isPermission)
    .filter((action) => action !== PERMISSIONS.propertyAll);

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

/** Who core says the member is: their name and when they joined, outside a transaction. */
export const coreUserOf = async (orgId: string, userId: string) => {
  const [user] = (await core.forOrg(orgId).users.list({ ids: userId, limit: 1 })).data;

  return user ? { name: user.fullName ?? user.username ?? userId, joined: user.createdAt } : null;
};

/** The organisation's one active property, or null when it has none or several. */
const onlyProperty = async (tx: Tx) => {
  const [only, another] = await tx
    .select({ id: properties.id })
    .from(properties)
    .where(eq(properties.status, 'active'))
    .limit(2);

  return only && !another ? only.id : null;
};

/**
 * Where an imported member works: every property when their core role saw every property, else
 * the property they were assigned, else the only one, as before roles moved.
 */
const importedProperty = async (tx: Tx, member: PluginMember, assigned: string | null) => {
  if (member.can(PERMISSIONS.propertyAll)) return { propertyId: null };

  const propertyId = assigned ?? (await onlyProperty(tx));

  return propertyId ? { propertyId } : null;
};

/**
 * Builds, once, the PMS role of a member core made before the organisation's cutover from the
 * `pms.*` permissions their core role gave them: «<name> — шилжүүлсэн эрх», in the property
 * they worked in. Marks them done first, so a second request at the same time imports nothing
 * and the token's `pms.*` is never read again for them.
 */
export const importRights = (member: PluginMember, user: { name: string; joined: string } | null) =>
  withOrg(member.orgId, async (tx) => {
    const marked = await tx
      .insert(roleImports)
      .values({ orgId: member.orgId, userId: member.userId })
      .onConflictDoNothing()
      .returning({ userId: roleImports.userId });

    const [cutover] = await tx.select({ at: roleCutovers.at }).from(roleCutovers);

    if (!marked[0] || !user || !cutover || new Date(user.joined) >= cutover.at) return;

    const permissions = tokenRights(member);

    const [pending] = await tx
      .select({ id: staff.id, propertyId: staff.propertyId })
      .from(staff)
      .where(eq(staff.userId, member.userId))
      .limit(1);

    const place = await importedProperty(tx, member, pending?.propertyId ?? null);

    if (permissions.length === 0 || !place) return;

    const [role] = await tx
      .insert(roles)
      .values({ orgId: member.orgId, name: `${user.name} — шилжүүлсэн эрх`, permissions })
      .returning({ id: roles.id });

    if (!role) return;

    await tx.delete(staff).where(eq(staff.userId, member.userId));
    await tx.insert(staff).values({
      orgId: member.orgId,
      userId: member.userId,
      roleId: role.id,
      propertyId: place.propertyId,
    });
  });
