import type { PluginMember } from '@erxes/plugin-sdk';
import { os } from '@orpc/server';
import type { Permission } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { ERRORS, fail } from '#/lib/errors.ts';

const base = os.$context<{ member: PluginMember }>().errors(ERRORS);

const allowed = (member: PluginMember, action: Permission, change: boolean) => {
  if (!member.can(action)) {
    throw fail('NOT_ALLOWED', `You need the ${action} permission`, { permission: action });
  }

  if (change && !member.canChange()) {
    throw fail('READ_ONLY', 'Read-only: this plugin left your plan');
  }
};

const inOrg = (action: Permission, change: boolean) =>
  base.middleware(async ({ context: { member }, next }) => {
    allowed(member, action, change);

    return withOrg(member.orgId, async (tx) => next({ context: { tx } }));
  });

export const reads = (action: Permission) => base.use(inOrg(action, false));

export const writes = (action: Permission) => base.use(inOrg(action, true));

export const signedIn = base;

export const callsCore = (action: Permission) =>
  base.use(({ context: { member }, next }) => {
    allowed(member, action, true);

    return next();
  });

export const needs = (member: PluginMember, action: Permission, what: string) => {
  if (!member.can(action)) {
    throw fail('NOT_ALLOWED', `You need the ${action} permission to ${what}`, {
      permission: action,
    });
  }
};
