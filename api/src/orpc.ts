import type { PluginMember } from '@erxes/plugin-sdk';
import { checksPermission } from '@erxes/plugin-sdk/openapi';
import { os } from '@orpc/server';
import type { Permission } from '#/core.ts';
import { asActor } from '#/db/actor.ts';
import { withOrg } from '#/db/client.ts';
import { HIGHER_TIERS, tierMissing, withinPlan } from '#/modules/access/services/tiers.ts';
import { ERRORS, fail } from '#/lib/errors.ts';

const base = os.$context<{ member: PluginMember }>().errors(ERRORS);

/** What a locked organisation still calls: MTO, to become a member, and who the member is. */
const openWhileLocked = (path: readonly string[]) =>
  path[0] === 'mto' || path.join('.') === 'settings.me';

/** The router's procedures, all but MTO's refused while `locked` says the organisation is. */
export const lockable = (locked: (member: PluginMember) => Promise<boolean>) =>
  base.use(async ({ context: { member }, path, next }) => {
    if (!openWhileLocked(path) && (await locked(member))) {
      throw fail(
        'MEMBERSHIP_REQUIRED',
        'Unlock it with an active MTO membership, or buy PMS on erxes.io',
      );
    }

    return next();
  });

/** A permission, or a list of them any one of which lets the member in. */
type Action = Permission | readonly [Permission, ...Permission[]];

const listOf = (action: Action): readonly [Permission, ...Permission[]] =>
  typeof action === 'string' ? [action] : action;

/** Refuses a member who may do none of `actions`: for their plan when it includes none of them. */
const refuse = (member: PluginMember, actions: readonly [Permission, ...Permission[]]) => {
  const tiers = actions.map((one) => tierMissing(member, one));
  const [tier] = tiers;

  if (tier && tiers.every(Boolean)) {
    throw fail('PLAN_REQUIRED', `This needs the ${HIGHER_TIERS[tier]} plan of PMS`, { tier });
  }

  throw fail('NOT_ALLOWED', `You need the ${actions.join(' or ')} permission`, {
    permission: actions[0],
  });
};

const allowed = (member: PluginMember, action: Action, change: boolean) => {
  const actions = listOf(action);

  if (!actions.some((one) => member.can(one))) refuse(member, actions);

  if (change && !member.canChange()) {
    throw fail('READ_ONLY', 'Read-only: this plugin left your plan');
  }
};

/** The member a procedure runs for, recorded beside each change it makes (`db/actor.ts`). */
const actorOf = (member: PluginMember, path: readonly string[]) => ({
  userId: member.userId,
  source: path.join('.'),
});

const inOrg = (action: Action, change: boolean) =>
  checksPermission(
    base.middleware(async ({ context, path, next }) => {
      const member = withinPlan(context.member);

      allowed(member, action, change);

      return asActor(actorOf(member, path), () =>
        withOrg(member.orgId, async (tx) => next({ context: { member, tx } })),
      );
    }),
    listOf(action),
    { reads: !change },
  );

const outsideOrg = (action: Action, change: boolean) =>
  checksPermission(
    base.middleware(({ context, path, next }) => {
      const member = withinPlan(context.member);

      allowed(member, action, change);

      return asActor(actorOf(member, path), () => next({ context: { member } }));
    }),
    listOf(action),
    { reads: !change },
  );

export const reads = (action: Action) => base.use(inOrg(action, false));

export const writes = (action: Action) => base.use(inOrg(action, true));

export const signedIn = base.use(
  checksPermission(
    base.middleware(({ context, next }) =>
      next({ context: { member: withinPlan(context.member) } }),
    ),
    [],
    { reads: true },
  ),
);

/**
 * A change any signed-in member may make to what is theirs, on any plan: it asks for no
 * permission, and is not marked a read, so a read-only key cannot call it.
 */
export const signedInChanges = base;

export const readsCore = (action: Action) => base.use(outsideOrg(action, false));

export const callsCore = (action: Action) => base.use(outsideOrg(action, true));

export const needs = (member: PluginMember, action: Permission, what: string) => {
  const tier = tierMissing(member, action);

  if (tier) {
    throw fail('PLAN_REQUIRED', `You need the ${HIGHER_TIERS[tier]} plan of PMS to ${what}`, {
      tier,
    });
  }

  if (!member.can(action)) {
    throw fail('NOT_ALLOWED', `You need the ${action} permission to ${what}`, {
      permission: action,
    });
  }
};
