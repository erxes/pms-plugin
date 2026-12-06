import { addMember } from './fake-team.ts';
import { ALL, clientAs, hotel, newOrg, staffIn } from './helpers.ts';

/**
 * One organisation with two hotels, A and B: its owner, who works in both (and core lists),
 * and a member assigned to each (`staff`, signed in as `staffId`).
 */
export const estate = async (orgId = newOrg()) => {
  const owner = clientAs(orgId, ALL, `owner-${orgId}`, 'owner');

  addMember(orgId, `owner-${orgId}`, 'owner');

  const a = await hotel(owner);
  const b = await hotel(owner);
  const staffA = `staff-a-${orgId}`;
  const staffB = `staff-b-${orgId}`;

  return {
    org: orgId,
    owner,
    a: { ...a, staff: await staffIn(orgId, a.property.id, staffA), staffId: staffA },
    b: { ...b, staff: await staffIn(orgId, b.property.id, staffB), staffId: staffB },
  };
};

export type Estate = Awaited<ReturnType<typeof estate>>;

/** How the API refuses to link a record to one from another property. */
export const wrongProperty = (field: string) => ({ code: 'WRONG_PROPERTY', data: { field } });
