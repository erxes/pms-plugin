import type { PluginMember } from '@erxes/plugin-sdk';
import { eq, type SQL, sql } from 'drizzle-orm';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { memberProperties } from '#/db/schema/access.ts';
import { properties } from '#/db/schema/property.ts';
import { fail } from '#/lib/errors.ts';
import { MANAGERS } from '#/modules/notifications/rules/notices.ts';

/** Where a member may work: every property, or the one they were assigned (none when null). */
export type PropertyAccess = { all: true } | { all: false; propertyId: string | null };

const isManager = (role: string) => MANAGERS.some((manager) => manager === role);

/** Owners, admins and members with `pms.property.all` work in every property. */
export const seesAllProperties = (member: Pick<PluginMember, 'role' | 'can'>) =>
  isManager(member.role) || member.can(PERMISSIONS.propertyAll);

const assignedProperty = async (tx: Tx, userId: string) => {
  const [row] = await tx
    .select({ propertyId: memberProperties.propertyId })
    .from(memberProperties)
    .where(eq(memberProperties.userId, userId));

  return row?.propertyId ?? null;
};

export const accessOf = async (tx: Tx, member: PluginMember): Promise<PropertyAccess> =>
  seesAllProperties(member)
    ? { all: true }
    : { all: false, propertyId: await assignedProperty(tx, member.userId) };

export const mayWorkIn = (access: PropertyAccess, propertyId: string) =>
  access.all || access.propertyId === propertyId;

export const assertPropertyAccess = (access: PropertyAccess, propertyId: string) => {
  if (!mayWorkIn(access, propertyId)) {
    throw fail('PROPERTY_ACCESS', 'You may not work in this property', { propertyId });
  }
};

/** Refuses a member who works in one property only: what they ask for spans every property. */
export const assertSeesAllProperties = (member: Pick<PluginMember, 'role' | 'can'>) => {
  if (!seesAllProperties(member)) {
    throw fail('PROPERTY_ACCESS', 'You need to work in every property', { propertyId: null });
  }
};

/** The `where` on `pms_properties.id` that keeps the properties a member may work in. */
export const accessibleProperties = (access: PropertyAccess): SQL | undefined => {
  if (access.all) return undefined;

  return access.propertyId === null ? sql`false` : eq(properties.id, access.propertyId);
};

/**
 * For a member core lists (notifications), who has a role but no PMS permissions: owners and
 * admins work everywhere, anyone else only in their assigned property.
 */
export const userMayWorkIn = async (
  tx: Tx,
  user: { userId: string; role: string },
  propertyId: string,
) => isManager(user.role) || (await assignedProperty(tx, user.userId)) === propertyId;
