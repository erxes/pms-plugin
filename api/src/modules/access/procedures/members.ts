import { User } from '@erxes/core-contract';
import { z } from 'zod';
import { core, PERMISSIONS } from '#/core.ts';
import { Id } from '#/lib/validation.ts';
import { readsCore } from '#/orpc.ts';
import { inProperty } from '../scope.ts';
import { membersIn, WORK, Work } from '../services/access.ts';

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
const list = readsCore(PERMISSIONS.view)
  .route({
    summary:
      'Names of the active members who work in property management, or of the members named, active or not',
  })
  .input(z.object({ ids: z.array(Id).min(1).max(PAGE).optional() }))
  .output(Members)
  .handler(async ({ input: { ids }, context: { member } }) => {
    const { data } = await core
      .forOrg(member.orgId)
      .users.list(
        ids
          ? { ids: ids.join(','), limit: ids.length }
          : { permission: PERMISSIONS.view, status: 'active', limit: PAGE },
      );

    return { items: data.map(shown) };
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
