import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { staff } from '#/db/schema/staff.ts';
import { fail } from '#/lib/errors.ts';
import { isManager } from '../rules/roles.ts';

/**
 * Refuses `NOT_ALLOWED` a member granting an action they do not hold themselves, so nobody gives
 * a role, or a member, more than they have. Core's owners and admins may grant anything.
 */
export const assertGrantable = (member: PluginMember, actions: readonly string[]) => {
  if (isManager(member.role)) return;

  const lacking = actions.find((action) => !member.can(action));

  if (lacking) {
    throw fail('NOT_ALLOWED', `You can't grant ${lacking}: you don't hold it`, {
      permission: lacking,
    });
  }
};

/** Refuses `OWN_ACCESS` a member changing their own place or PMS role; owners and admins may. */
export const assertNotOwn = (member: PluginMember, userId: string) => {
  if (!isManager(member.role) && member.userId === userId) {
    throw fail('OWN_ACCESS', 'You can’t change your own PMS role or place');
  }
};

/** Refuses `OWN_ACCESS` a member changing the PMS role they hold; owners and admins may. */
export const assertNotOwnRole = async (tx: Tx, member: PluginMember, roleId: string) => {
  if (isManager(member.role)) return;

  const [own] = await tx
    .select({ roleId: staff.roleId })
    .from(staff)
    .where(eq(staff.userId, member.userId));

  if (own?.roleId === roleId) throw fail('OWN_ACCESS', 'You can’t change the PMS role you hold');
};
