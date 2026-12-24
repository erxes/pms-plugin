import { memberName, type Member } from 'erxes-ui';
import type { Outputs } from '~/lib/api.ts';

/** A PMS role: a preset, which is copied rather than changed, or one of the organisation's own. */
export type Role = Outputs['role']['list']['items'][number];

/** A team member as core lists them, with core's role, which makes owners and admins managers. */
export type TeamMember = Pick<Member, 'id' | 'fullName' | 'username' | 'email'> & { role: string };

/** Where PMS lets a member work: a property (every one when null), a role and outlets. */
export interface Assignment {
  userId: string;
  propertyId: string | null;
  roleId: string | null;
  outletIds: string[];
}

/** One member's row on Settings › Staff. */
export interface StaffRow {
  id: string;
  name: string;
  /** Core's owners and admins, who have every PMS right in every property. */
  manager: boolean;
  assignment: Assignment | null;
  /** Still on the rights core's role gave them before PMS had roles, until PMS gives a role. */
  waiting: boolean;
  /** The PMS role's name; null for no role. */
  role: string | null;
  /** The property's name; null for every property, or for no place at all. */
  property: string | null;
  /** The outlets' names; empty for every outlet. */
  outlets: string[];
}

const MANAGERS = new Set(['owner', 'admin']);

/** The names a row shows, by id. */
export interface StaffNames {
  roles: ReadonlyMap<string, string>;
  properties: ReadonlyMap<string, string>;
  outlets: ReadonlyMap<string, string>;
}

const nameOf = (map: ReadonlyMap<string, string>, id: string | null | undefined) =>
  (id && map.get(id)) ?? null;

/** Each member with where PMS lets them work, named. */
export const staffRows = (
  members: TeamMember[],
  assignments: Assignment[],
  waiting: readonly string[],
  names: StaffNames,
): StaffRow[] => {
  const assigned = new Map(assignments.map((one) => [one.userId, one]));
  const onOldRights = new Set(waiting);

  return members.map((member) => {
    const assignment = assigned.get(member.id) ?? null;

    return {
      id: member.id,
      name: memberName(member),
      manager: MANAGERS.has(member.role),
      assignment,
      waiting: onOldRights.has(member.id),
      role: nameOf(names.roles, assignment?.roleId),
      property: nameOf(names.properties, assignment?.propertyId),
      outlets: (assignment?.outletIds ?? []).map((id) => names.outlets.get(id) ?? id),
    };
  });
};

/** The property select's choice for a member who works in all of them. */
export const EVERY_PROPERTY = 'all';

/** What the property select shows: where the member works, or '' while PMS gave them no place. */
export const placeShown = ({ assignment }: StaffRow) =>
  assignment ? (assignment.propertyId ?? EVERY_PROPERTY) : '';

/** The place to save: null for every property, undefined while none was picked. */
export const placePicked = (picked: string) => {
  if (picked === '') return undefined;

  return picked === EVERY_PROPERTY ? null : picked;
};

/** The role select's choices that are no PMS role. */
export const NO_ROLE = 'none';
export const OLD_RIGHTS = 'old-rights';

/** What the role select shows for a member: their role, their old rights or no role. */
export const roleShown = (row: StaffRow) =>
  row.assignment?.roleId ?? (row.waiting ? OLD_RIGHTS : NO_ROLE);

/** The role to save: undefined, which keeps what the member has, unless another was picked. */
export const roleChange = (row: StaffRow, picked: string) => {
  if (picked === roleShown(row)) return undefined;

  return picked === NO_ROLE ? null : picked;
};
