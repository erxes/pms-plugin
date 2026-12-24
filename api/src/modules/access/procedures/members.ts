import { User } from '@erxes/core-contract';
import { z } from 'zod';
import { core, PERMISSIONS } from '#/core.ts';
import { Id } from '#/lib/validation.ts';
import { readsCore } from '#/orpc.ts';
import { TILL_READS } from '#/modules/restaurant/rules/access.ts';
import { inProperty } from '../scope.ts';
import { MANAGERS } from '../rules/roles.ts';
import { membersIn, staffMemberIds, WORK, Work } from '../services/access.ts';

/** A colleague as staff see them: a name to show, not how to reach them. */
const Member = User.pick({
  id: true,
  fullName: true,
  username: true,
  avatarUrl: true,
  status: true,
});

type Member = z.infer<typeof Member>;

const Members = z.object({ items: z.array(Member) });

/** The most members one call names. */
const PAGE = 100;

const shown = ({ id, fullName, username, avatarUrl, status }: Member): Member => ({
  id,
  fullName,
  username,
  avatarUrl,
  status,
});

// Core lists the team only to members who may manage it; staff still need their colleagues'
// names on tasks, folios and the audit log, so PMS reads them with its own `users:read` scope.
const list = readsCore(TILL_READS)
  .route({
    summary:
      'Names of the active members who work in property management, or of the members named, active or not',
  })
  .input(z.object({ ids: z.array(Id).min(1).max(PAGE).optional() }))
  .output(Members)
  .handler(async ({ input: { ids }, context: { member } }) => {
    const { users } = core.forOrg(member.orgId);

    if (ids)
      return {
        items: (await users.list({ ids: ids.join(','), limit: ids.length })).data.map(shown),
      };

    // Who works in PMS: core's owners and admins, and every member PMS gives a role.
    const staffIds = (await staffMemberIds(member.orgId)).slice(0, PAGE);

    const pages = await Promise.all([
      ...MANAGERS.map((role) => users.list({ role, status: 'active', limit: PAGE })),
      ...(staffIds.length
        ? [users.list({ ids: staffIds.join(','), status: 'active', limit: PAGE })]
        : []),
    ]);

    const people = new Map(pages.flatMap((page) => page.data).map((person) => [person.id, person]));

    return { items: [...people.values()].slice(0, PAGE).map(shown) };
  });

const assignable = readsCore(PERMISSIONS.view)
  .use(inProperty())
  .route({
    summary: 'The active members who may be given this work in the property: whose role does it',
  })
  .input(z.object({ propertyId: Id, work: Work }))
  .output(Members)
  .handler(async ({ input: { propertyId, work }, context: { member } }) => ({
    items: (await membersIn(member.orgId, propertyId, { permission: WORK[work] })).map(shown),
  }));

export const memberProcedures = { list, assignable };
