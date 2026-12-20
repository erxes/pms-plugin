import type { PluginMember } from '@erxes/plugin-sdk';
import { type Column, eq, inArray, type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import { core, type Permission, PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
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

/**
 * Another member, as core lists them: their role, and whether it grants `pms.property.all`
 * (a custom role may). Someone core does not list has no role and no permissions.
 */
export interface Colleague {
  userId: string;
  role: string;
  allProperties: boolean;
}

/** Asks core who `userId` is; outside a transaction, as every core call. */
export const colleagueOf = async (orgId: string, userId: string): Promise<Colleague> => {
  const { users } = core.forOrg(orgId);

  const [listed, granted] = await Promise.all([
    users.list({ ids: userId, limit: 1 }),
    users.list({ ids: userId, permission: PERMISSIONS.propertyAll, limit: 1 }),
  ]);

  return {
    userId,
    role: listed.data[0]?.role ?? '',
    allProperties: granted.data.length > 0,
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

/** A colleague given work, and whether core says their role lets them do it. */
export interface Assignee extends Colleague {
  qualified: boolean;
}

/** The colleague a procedure gives work to, asked of core before its transaction; none, null. */
export const assigneeOf = async (
  orgId: string,
  assigneeId: string | null | undefined,
  work: Work,
): Promise<Assignee | null> => {
  if (!assigneeId) return null;

  const [colleague, qualified] = await Promise.all([
    colleagueOf(orgId, assigneeId),
    core
      .forOrg(orgId)
      .users.list({ ids: assigneeId, permission: WORK[work], isActive: true, limit: 1 }),
  ]);

  return { ...colleague, qualified: qualified.data.length > 0 };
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
    throw fail('NOT_QUALIFIED', 'That member’s role may not do this work', {
      field: 'assigneeId',
    });
  }

  if (!(await colleagueMayWorkIn(tx, assignee, propertyId))) {
    throw fail('WRONG_PROPERTY', 'That member may not work in this property', {
      field: 'assigneeId',
    });
  }
};

/** Of these members, by id, the ones not assigned elsewhere: those whose workplace is the property. */
const workingIn = async (tx: Tx, userIds: string[], propertyId: string) => {
  if (!userIds.length) return new Set<string>();

  const assigned = new Map(
    (
      await tx
        .select({ userId: memberProperties.userId, propertyId: memberProperties.propertyId })
        .from(memberProperties)
        .where(inArray(memberProperties.userId, userIds))
    ).map((row) => [row.userId, row.propertyId]),
  );

  const only = await onlyProperty(tx);

  return new Set(userIds.filter((id) => (assigned.get(id) ?? only) === propertyId));
};

/**
 * Of members as core lists them (at most a page), the ones who may work in the property, by the
 * rule the guard applies: managers and `pms.property.all` holders anywhere, others where they work.
 */
export const colleaguesIn = async <Person extends { id: string; role: string }>(
  orgId: string,
  people: Person[],
  propertyId: string,
) => {
  const others = people.filter((person) => !isManager(person.role)).map((person) => person.id);

  if (!others.length) return people;

  const granted = await core.forOrg(orgId).users.list({
    ids: others.join(','),
    permission: PERMISSIONS.propertyAll,
    limit: others.length,
  });

  const everywhere = new Set(granted.data.map((user) => user.id));

  const here = await withOrg(orgId, (tx) =>
    workingIn(
      tx,
      others.filter((id) => !everywhere.has(id)),
      propertyId,
    ),
  );

  return people.filter(({ id, role }) => isManager(role) || everywhere.has(id) || here.has(id));
};

/** The most members listed for one property. */
export const MAX_MEMBERS = 500;

/** How many members core lists a page. */
export const MEMBER_PAGE = 100;

type Listed = Awaited<ReturnType<ReturnType<typeof core.forOrg>['users']['list']>>['data'];

/**
 * The active members core lists for the query who may work in the property, page by page, until
 * `MAX_MEMBERS` of them are found. Filtering each page first keeps members of this property
 * that core lists late.
 */
export const membersIn = async (
  orgId: string,
  propertyId: string,
  query: { ids?: string; role?: string; permission?: string },
  cursor?: string,
  found: Listed = [],
): Promise<Listed> => {
  const page = await core
    .forOrg(orgId)
    .users.list({ ...query, isActive: true, limit: MEMBER_PAGE, cursor });

  const all = [...found, ...(await colleaguesIn(orgId, page.data, propertyId))];
  const next = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;

  return next && all.length < MAX_MEMBERS ? membersIn(orgId, propertyId, query, next, all) : all;
};
