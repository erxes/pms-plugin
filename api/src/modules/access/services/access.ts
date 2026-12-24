import type { PluginMember } from '@erxes/plugin-sdk';
import { and, type Column, eq, inArray, isNotNull, type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import { core, type Permission, PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { properties } from '#/db/schema/property.ts';
import { roles, staff } from '#/db/schema/staff.ts';
import { fail } from '#/lib/errors.ts';
import { isManager } from '../rules/roles.ts';

/** Where a member may work: every property, or one (`workplaceOf`; none when null). */
export type PropertyAccess = { all: true } | { all: false; propertyId: string | null };

/** Owners, admins and members with `pms.property.all` work in every property. */
export const seesAllProperties = (member: Pick<PluginMember, 'role' | 'can'>) =>
  isManager(member.role) || member.can(PERMISSIONS.propertyAll);

const assignedProperty = async (tx: Tx, userId: string) => {
  const [row] = await tx
    .select({ propertyId: staff.propertyId })
    .from(staff)
    .where(and(eq(staff.userId, userId), isNotNull(staff.propertyId)))
    .limit(1);

  return row?.propertyId ?? null;
};

/** The organisation's one active property, or null when it has none or several. */
export const onlyProperty = async (tx: Tx) => {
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

const accessFor = async (tx: Tx, userId: string, all: boolean): Promise<PropertyAccess> =>
  all ? { all: true } : { all: false, propertyId: await workplaceOf(tx, userId) };

export const accessOf = (tx: Tx, member: PluginMember) =>
  accessFor(tx, member.userId, seesAllProperties(member));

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

/** The PMS roles of `userIds` and where each holds them (`propertyId` null: every property). */
const pmsStaffOf = (orgId: string, userIds: string[]) =>
  userIds.length
    ? withOrg(orgId, (tx) =>
        tx
          .select({
            userId: staff.userId,
            propertyId: staff.propertyId,
            permissions: roles.permissions,
          })
          .from(staff)
          .innerJoin(roles, eq(roles.id, staff.roleId))
          .where(inArray(staff.userId, userIds)),
      )
    : Promise.resolve([]);

/** The members PMS gives a role, each once. */
export const staffMemberIds = (orgId: string) =>
  withOrg(orgId, async (tx) =>
    (
      await tx
        .selectDistinct({ userId: staff.userId })
        .from(staff)
        .where(isNotNull(staff.roleId))
        .orderBy(staff.userId)
    ).map((row) => row.userId),
  );

/** The members who hold one of `roleIds`, each once; `membersIn` then keeps those of a property. */
export const holdersOf = (orgId: string, roleIds: string[]) =>
  roleIds.length
    ? withOrg(orgId, async (tx) =>
        (
          await tx
            .selectDistinct({ userId: staff.userId })
            .from(staff)
            .where(inArray(staff.roleId, roleIds))
            .orderBy(staff.userId)
        ).map((row) => row.userId),
      )
    : Promise.resolve([]);

type StaffRight = Awaited<ReturnType<typeof pmsStaffOf>>[number];

/** Whether a PMS role lets its holder do `permission` (any, when none is asked) in the property. */
const grants = (right: StaffRight, propertyId: string, permission?: string) =>
  (right.propertyId === null || right.propertyId === propertyId) &&
  (!permission || right.permissions.includes(permission));

/**
 * Another member: their role in core, and whether their PMS role works in every property.
 * Someone core does not list has no role, and someone without a PMS role no rights.
 */
export interface Colleague {
  userId: string;
  role: string;
  allProperties: boolean;
}

/** Asks core and PMS who `userId` is; outside a transaction, as every core call. */
export const colleagueOf = async (orgId: string, userId: string): Promise<Colleague> => {
  const [listed, rights] = await Promise.all([
    core.forOrg(orgId).users.list({ ids: userId, limit: 1 }),
    pmsStaffOf(orgId, [userId]),
  ]);

  return {
    userId,
    role: listed.data[0]?.role ?? '',
    allProperties: rights.some((right) => right.propertyId === null),
  };
};

/** The kinds of work a member is given. */
export const Work = z.enum(['housekeeping', 'maintenance']);

export type Work = z.infer<typeof Work>;

/** The permission that lets a member do each kind of work. */
export const WORK: Record<Work, Permission> = {
  housekeeping: PERMISSIONS.housekeepingWork,
  maintenance: PERMISSIONS.maintenanceWork,
};

/** A colleague given work, and whether they are active and their PMS role does it. */
export interface Assignee extends Colleague {
  qualified: boolean;
}

/** The colleague a procedure gives work to, asked before its transaction; none, null. */
export const assigneeOf = async (
  orgId: string,
  assigneeId: string | null | undefined,
  work: Work,
): Promise<Assignee | null> => {
  if (!assigneeId) return null;

  const [colleague, active, rights] = await Promise.all([
    colleagueOf(orgId, assigneeId),
    core.forOrg(orgId).users.list({ ids: assigneeId, isActive: true, limit: 1 }),
    pmsStaffOf(orgId, [assigneeId]),
  ]);

  const does =
    isManager(colleague.role) || rights.some((right) => right.permissions.includes(WORK[work]));

  return { ...colleague, qualified: active.data.length > 0 && does };
};

/** Whether a colleague works in every property: owners, admins and `pms.property.all`. */
export const colleagueWorksEverywhere = (colleague: Colleague) =>
  isManager(colleague.role) || colleague.allProperties;

/** Where another member may work, by the rule the guard applies to a signed-in one. */
export const colleagueMayWorkIn = async (tx: Tx, colleague: Colleague, propertyId: string) =>
  mayWorkIn(await accessFor(tx, colleague.userId, colleagueWorksEverywhere(colleague)), propertyId);

/**
 * Refuses giving a property's work to a member whose role may not do it, or who may not open
 * that property.
 */
export const assertAssignable = async (tx: Tx, assignee: Assignee | null, propertyId: string) => {
  if (!assignee) return;

  if (!assignee.qualified) {
    throw fail('NOT_QUALIFIED', 'That member is not active or their role may not do this work', {
      field: 'assigneeId',
    });
  }

  if (!(await colleagueMayWorkIn(tx, assignee, propertyId))) {
    throw fail('WRONG_PROPERTY', 'That member may not work in this property', {
      field: 'assigneeId',
    });
  }
};

/**
 * Of members as core lists them (at most a page), the ones who may work in the property, by the
 * rule the guard applies: managers anywhere, others where their PMS role is, and only when it
 * grants `permission` if one is asked.
 */
const colleaguesIn = async <Person extends { id: string; role: string }>(
  orgId: string,
  people: Person[],
  propertyId: string,
  permission?: string,
) => {
  const others = people.filter((person) => !isManager(person.role)).map((person) => person.id);
  const rights = await pmsStaffOf(orgId, others);

  return people.filter(
    ({ id, role }) =>
      isManager(role) ||
      rights.some((right) => right.userId === id && grants(right, propertyId, permission)),
  );
};

/** The most members listed for one property. */
export const MAX_MEMBERS = 500;

/** How many members core lists a page. */
export const MEMBER_PAGE = 100;

type Listed = Awaited<ReturnType<ReturnType<typeof core.forOrg>['users']['list']>>['data'];

/**
 * The active members core lists for the query who may work in the property (and whose PMS role
 * grants `permission`, when asked), page by page, until `MAX_MEMBERS` of them are found. Filtering each page first keeps members of this property
 * that core lists late.
 */
export const membersIn = async (
  orgId: string,
  propertyId: string,
  { permission, ...query }: { ids?: string; role?: string; permission?: string; kind?: 'member' },
): Promise<Listed> => {
  const from = async (cursor: string | undefined, found: Listed): Promise<Listed> => {
    const page = await core
      .forOrg(orgId)
      .users.list({ ...query, isActive: true, limit: MEMBER_PAGE, cursor });

    const all = [...found, ...(await colleaguesIn(orgId, page.data, propertyId, permission))];
    const next = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;

    return next && all.length < MAX_MEMBERS ? from(next, all) : all;
  };

  return from(undefined, []);
};
