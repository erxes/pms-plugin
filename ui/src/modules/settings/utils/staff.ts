import { memberName, type Member } from 'erxes-ui';

/** A team member as core lists them, with the role that may let them work in every property. */
export type TeamMember = Pick<Member, 'id' | 'fullName' | 'username' | 'email'> & { role: string };

/** One member's row on Settings › Staff: where they work. */
export interface StaffRow {
  userId: string;
  name: string;
  /** The role's name as core's roles list it; its key until that list loads. */
  role: string;
  access: 'all' | 'one' | 'none';
  propertyId: string | null;
}

/** Core's roles that work in every property, as the API's access rule says. */
const EVERY_PROPERTY_ROLES = new Set(['owner', 'admin']);

/**
 * Each member with the property they work in. Owners, admins and `allUserIds` (custom roles with
 * `pms.property.all`) work in every property, whatever an assignment says. `roleNames` maps a
 * role's key (`r_…` for a custom role) to its name.
 */
export const staffRows = (
  members: TeamMember[],
  assignments: { userId: string; propertyId: string | null }[],
  allUserIds: ReadonlySet<string>,
  roleNames: ReadonlyMap<string, string>,
): StaffRow[] => {
  const assigned = new Map(assignments.map(({ userId, propertyId }) => [userId, propertyId]));

  return members.map((member) => {
    const all = EVERY_PROPERTY_ROLES.has(member.role) || allUserIds.has(member.id);
    const propertyId = all ? null : (assigned.get(member.id) ?? null);

    return {
      userId: member.id,
      name: memberName(member),
      role: roleNames.get(member.role) ?? member.role,
      access: all ? 'all' : propertyId ? 'one' : 'none',
      propertyId,
    };
  });
};
