import type { PluginMember } from '@erxes/plugin-sdk';
import { type Column, eq, type SQL, sql } from 'drizzle-orm';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { memberProperties } from '#/db/schema/access.ts';
import { properties } from '#/db/schema/property.ts';
import { fail } from '#/lib/errors.ts';
import { MANAGERS } from '../rules/roles.ts';

/** Where a member may work: every property, or one (`workplaceOf`; none when null). */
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
 * The property a member works in: the one they were assigned, else the organisation's only
 * active property, so a one-property hotel needs no assignments.
 */
const workplaceOf = async (tx: Tx, userId: string) =>
  (await assignedProperty(tx, userId)) ?? (await onlyProperty(tx));

export const accessOf = async (tx: Tx, member: PluginMember): Promise<PropertyAccess> =>
  seesAllProperties(member)
    ? { all: true }
    : { all: false, propertyId: await workplaceOf(tx, member.userId) };

export const mayWorkIn = (access: PropertyAccess, propertyId: string) =>
  access.all || access.propertyId === propertyId;

export const assertPropertyAccess = (access: PropertyAccess, propertyId: string) => {
  if (!mayWorkIn(access, propertyId)) {
    throw fail('PROPERTY_ACCESS', 'You may not work in this property', { propertyId });
  }
};

/** Refuses a member who works in no property: one who sees all, or one with a workplace, may. */
export const assertWorksSomewhere = (access: PropertyAccess) => {
  if (!access.all && access.propertyId === null) {
    throw fail('PROPERTY_ACCESS', 'You are not assigned to a property', { propertyId: null });
  }
};

/** Refuses a member who works in one property only: what they ask for spans every property. */
export const assertSeesAllProperties = (member: Pick<PluginMember, 'role' | 'can'>) => {
  if (!seesAllProperties(member)) {
    throw fail('PROPERTY_ACCESS', 'You need to work in every property', { propertyId: null });
  }
};

/**
 * The `where` that keeps the rows of the properties a member may work in, on `column`
 * (`pms_properties.id`, or a record's property).
 */
export const accessibleProperties = (
  access: PropertyAccess,
  column: Column = properties.id,
): SQL | undefined => {
  if (access.all) return undefined;

  return access.propertyId === null ? sql`false` : eq(column, access.propertyId);
};

/**
 * Refuses giving a property's work to a member who works in another one: the property they were
 * assigned, else the organisation's only one. Owners, admins and members with `pms.property.all`
 * have no assignment, so they are refused nowhere; their role and permissions are core's, read
 * outside the transaction this runs in.
 */
export const assertAssignable = async (tx: Tx, userId: string, propertyId: string) => {
  const workplace = await workplaceOf(tx, userId);

  if (workplace !== null && workplace !== propertyId) {
    throw fail('WRONG_PROPERTY', 'That member works in another property', {
      field: 'assigneeId',
    });
  }
};

/**
 * For a member core lists (notifications), who has a role but no PMS permissions: owners and
 * admins work everywhere, anyone else only where `workplaceOf` puts them.
 */
export const userMayWorkIn = async (
  tx: Tx,
  user: { userId: string; role: string },
  propertyId: string,
) => isManager(user.role) || (await workplaceOf(tx, user.userId)) === propertyId;
