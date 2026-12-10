import type { PluginMember } from '@erxes/plugin-sdk';
import { checksPermission } from '@erxes/plugin-sdk/openapi';
import { os } from '@orpc/server';
import type { Permission } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { ERRORS, fail } from '#/lib/errors.ts';

const base = os.$context<{ member: PluginMember }>().errors(ERRORS);

/** A permission, or a list of them any one of which lets the member in. */
type Action = Permission | readonly [Permission, ...Permission[]];

const listOf = (action: Action): readonly [Permission, ...Permission[]] =>
  typeof action === 'string' ? [action] : action;

const allowed = (member: PluginMember, action: Action, change: boolean) => {
  const actions = listOf(action);

  if (!actions.some((one) => member.can(one))) {
    throw fail('NOT_ALLOWED', `You need the ${actions.join(' or ')} permission`, {
      permission: actions[0],
    });
  }

  if (change && !member.canChange()) {
    throw fail('READ_ONLY', 'Read-only: this plugin left your plan');
  }
};

const inOrg = (action: Action, change: boolean) =>
  checksPermission(
    base.middleware(async ({ context: { member }, next }) => {
      allowed(member, action, change);

      return withOrg(member.orgId, async (tx) => next({ context: { tx } }));
    }),
    listOf(action),
    { reads: !change },
  );

const outsideOrg = (action: Action, change: boolean) =>
  checksPermission(
    base.middleware(({ context: { member }, next }) => {
      allowed(member, action, change);

      return next();
    }),
    listOf(action),
    { reads: !change },
  );

export const reads = (action: Action) => base.use(inOrg(action, false));

export const writes = (action: Action) => base.use(inOrg(action, true));

export const signedIn = base.use(
  checksPermission(
    base.middleware(({ next }) => next()),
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
  if (!member.can(action)) {
    throw fail('NOT_ALLOWED', `You need the ${action} permission to ${what}`, {
      permission: action,
    });
  }
};
