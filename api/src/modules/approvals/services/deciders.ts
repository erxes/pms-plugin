import { core, PERMISSIONS } from '#/core.ts';
import { colleaguesIn } from '#/modules/access/services/access.ts';

const PAGE = 100;

/**
 * Whether a member besides `userId` may decide the property's approvals: active, allowed
 * `pms.approval.decide` (owners are), and working in the property. Asks core page by page.
 */
const anotherDecides = async (
  orgId: string,
  propertyId: string,
  userId: string,
  cursor?: string,
): Promise<boolean> => {
  const page = await core.forOrg(orgId).users.list({
    permission: PERMISSIONS.approvalDecide,
    kind: 'member',
    isActive: true,
    limit: PAGE,
    cursor,
  });

  const others = page.data.filter(({ id }) => id !== userId).map(({ id, role }) => ({ id, role }));

  if ((await colleaguesIn(orgId, others, propertyId)).length) return true;

  const next = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;

  return next ? anotherDecides(orgId, propertyId, userId, next) : false;
};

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
