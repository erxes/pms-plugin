import { readsByPost } from '@erxes/core-contract/common';
import type { PluginMember } from '@erxes/plugin-sdk';
import { checksPermission } from '@erxes/plugin-sdk/openapi';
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

/** The API document names `action` on each route, so the assistant offers it only to who holds it. */
const inOrg = (action: Permission, change: boolean) =>
  checksPermission(
    base.middleware(async ({ context: { member }, next }) => {
      allowed(member, action, change);

      return withOrg(member.orgId, async (tx) => next({ context: { tx } }));
    }),
    [action],
  );

/** A read. The API document marks it one (`readsByPost`), so agents and MCP clients run it without asking. */
export const reads = (action: Permission) =>
  base.route({ spec: readsByPost }).use(inOrg(action, false));

export const writes = (action: Permission) => base.use(inOrg(action, true));

export const signedIn = base;

export const callsCore = (action: Permission) =>
  base.use(
    checksPermission(
      base.middleware(({ context: { member }, next }) => {
        allowed(member, action, true);

        return next();
      }),
      [action],
    ),
  );

export const needs = (member: PluginMember, action: Permission, what: string) => {
  if (!member.can(action)) {
    throw fail('NOT_ALLOWED', `You need the ${action} permission to ${what}`, {
      permission: action,
    });
  }
};
