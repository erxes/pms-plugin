import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { staff, staffOutlets } from '#/db/schema/staff.ts';
import { PERMISSIONS } from '#/core.ts';
import { fail } from '#/lib/errors.ts';
import { isManager } from '../rules/roles.ts';
import { outletsOf } from '../scope.ts';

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

/** The actions done at an outlet, which `inOutlet` limits to the outlets a member works at. */
const OUTLET_WORK: ReadonlySet<string> = new Set([
  PERMISSIONS.checkView,
  PERMISSIONS.checkWork,
  PERMISSIONS.checkDiscount,
  PERMISSIONS.checkPay,
  PERMISSIONS.kitchenWork,
]);

/** Where a member holds a role: a property (null: every one) and outlets (none: every one). */
interface Held {
  roleId: string | null;
  propertyId: string | null;
  outletIds: string[];
}

/** Whether `after` keeps the role and reaches nowhere `before` did not. */
const isWithin = (before: Held, after: Held) =>
  before.roleId === after.roleId &&
  (before.propertyId === null || before.propertyId === after.propertyId) &&
  (!before.outletIds.length ||
    (after.outletIds.length > 0 && after.outletIds.every((id) => before.outletIds.includes(id))));

/**
 * Refuses a member granting `actions` they do not hold (`NOT_ALLOWED`), or POS work at outlets
 * they don't work at (`NOT_IN_OUTLET`). `places` are the outlets of each member who gets the
 * actions; none named is every outlet.
 */
const assertGrantableAt = async (
  tx: Tx,
  member: PluginMember,
  actions: readonly string[],
  places: string[][],
) => {
  assertGrantable(member, actions);

  const own = actions.some((action) => OUTLET_WORK.has(action)) && (await outletsOf(tx, member));

  if (!own) return;

  const outside = places.flat().find((id) => !own.includes(id));

  if (outside !== undefined || places.some((outletIds) => !outletIds.length)) {
    throw fail('NOT_IN_OUTLET', 'You can’t give POS work at an outlet you don’t work at', {
      outletId: outside ?? null,
    });
  }
};

/**
 * Refuses a member leaving another with a role (`actions`) they may not grant where it is held.
 * A role kept in a wider or another place is granted there; one kept in a narrower place is not.
 */
export const assertMayPlace = async (
  tx: Tx,
  member: PluginMember,
  { before, after, actions }: { before: Held | undefined; after: Held; actions: string[] },
) => {
  if (before && isWithin(before, after)) return;

  await assertGrantableAt(tx, member, actions, [after.outletIds]);
};

/** Refuses a member adding `actions` to a role they may not grant where its holders work. */
export const assertMayAdd = async (
  tx: Tx,
  member: PluginMember,
  roleId: string,
  actions: readonly string[],
) => {
  const rows = await tx
    .select({ userId: staff.userId, outletId: staffOutlets.outletId })
    .from(staff)
    .leftJoin(staffOutlets, eq(staffOutlets.userId, staff.userId))
    .where(eq(staff.roleId, roleId));

  const places = [...Map.groupBy(rows, (row) => row.userId).values()].map((held) =>
    held.flatMap((row) => row.outletId ?? []),
  );

  await assertGrantableAt(tx, member, actions, places);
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
