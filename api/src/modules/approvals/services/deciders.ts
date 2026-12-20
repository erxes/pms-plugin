import { PERMISSIONS } from '#/core.ts';
import { membersIn } from '#/modules/access/services/access.ts';

/**
 * Whether a member besides `userId` may decide the property's approvals: active, allowed
 * `pms.approval.decide` (owners are), and working in the property.
 */
const anotherDecides = async (orgId: string, propertyId: string, userId: string) =>
  (
    await membersIn(orgId, propertyId, { permission: PERMISSIONS.approvalDecide, kind: 'member' })
  ).some(({ id }) => id !== userId);

/**
 * A member approves their own request only when nobody else may decide it: a property run by
 * one member, who would otherwise never get a refund, discount or reopen approved.
 */
export const decidesAlone = async (
  member: { orgId: string; userId: string },
  approval: { propertyId: string; requestedBy: string },
) =>
  approval.requestedBy === member.userId &&
  !(await anotherDecides(member.orgId, approval.propertyId, member.userId));
