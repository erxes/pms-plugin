import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError, os } from '@orpc/server';
import type { Permission } from '#/core.ts';
import { withOrg } from '#/db/client.ts';

const base = os.$context<{ member: PluginMember }>();

const allowed = (member: PluginMember, action: Permission, change: boolean) => {
  if (!member.can(action)) {
    throw new ORPCError('FORBIDDEN', { message: `You need the ${action} permission` });
  }

  if (change && !member.canChange()) {
    throw new ORPCError('FORBIDDEN', { message: 'Read-only: this plugin left your plan' });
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
    throw new ORPCError('FORBIDDEN', { message: `You need the ${action} permission to ${what}` });
  }
};
