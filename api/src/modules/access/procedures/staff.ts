import type { PluginMember } from '@erxes/plugin-sdk';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { recordAudit } from '#/db/outbox.ts';
import { outlets } from '#/db/schema/restaurant.ts';
import { roles, staff, staffOutlets } from '#/db/schema/staff.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { fail, found } from '#/lib/errors.ts';
import { Id } from '#/lib/validation.ts';
import { openProperty } from '#/modules/properties/procedures/properties.ts';
import { callsCore, readsCore, writes } from '#/orpc.ts';
import { acrossProperties } from '../scope.ts';
import { assertMayPlace, assertNotOwn } from '../services/grants.ts';
import {
  coreUserOf,
  importedRole,
  markImported,
  oldRightsOf,
  waitingMembers,
} from '../services/legacy.ts';

/** Where a member works: one property, or every property when `propertyId` is null. */
const Assignment = z.object({
  userId: z.string(),
  propertyId: z.string().nullable(),
  roleId: z.string().nullable(),
  outletIds: z.array(z.string()),
});

const outletsOf = async (tx: Tx, userIds: string[]) => {
  const rows = await tx
    .select({ userId: staffOutlets.userId, outletId: staffOutlets.outletId })
    .from(staffOutlets)
    .where(inArray(staffOutlets.userId, userIds))
    .orderBy(asc(staffOutlets.outletId));

  return (userId: string) => rows.filter((row) => row.userId === userId).map((row) => row.outletId);
};

/**
 * The outlets a member is to work at: each must be in `propertyId`, or in any property when it is
 * null (`NOT_FOUND` otherwise).
 */
const outletsIn = async (tx: Tx, propertyId: string | null, outletIds: string[]) => {
  const wanted = [...new Set(outletIds)];

  if (!wanted.length) return wanted;

  const there = await tx
    .select({ id: outlets.id })
    .from(outlets)
    .where(
      and(
        propertyId === null ? undefined : eq(outlets.propertyId, propertyId),
        inArray(outlets.id, wanted),
      ),
    );

  for (const id of wanted)
    found(
      there.find((outlet) => outlet.id === id),
      'outlet',
    );

  return wanted;
};

// Who works where is decided across every property, by a member who works in every one.
const list = readsCore(PERMISSIONS.propertyManage)
  .use(acrossProperties)
  .route({
    summary:
      'List the members PMS gives a place to work (a property or every one), and those still working on old rights from core, until they are assigned or taken off',
  })
  .output(z.object({ items: z.array(Assignment), waiting: z.array(z.string()) }))
  .handler(async ({ context: { member } }) => {
    const waiting = await waitingMembers(member.orgId);

    return withOrg(member.orgId, async (tx) => {
      const rows = await tx
        .select({ userId: staff.userId, propertyId: staff.propertyId, roleId: staff.roleId })
        .from(staff)
        .orderBy(asc(staff.userId));

      const outletIdsOf = await outletsOf(
        tx,
        rows.map((row) => row.userId),
      );

      const withRole = new Set(rows.filter((row) => row.roleId).map((row) => row.userId));

      return {
        items: rows.map((row) => ({ ...row, outletIds: outletIdsOf(row.userId) })),
        waiting: waiting.map((user) => user.id).filter((userId) => !withRole.has(userId)),
      };
    });
  });

const Assign = z.object({
  userId: Id,
  propertyId: Id.nullable(),
  roleId: Id.nullable().optional(),
  outletIds: z.array(Id).max(100).optional(),
});

/** The role `roleId`, held shared until commit so it is not deleted meanwhile, and its actions. */
const roleToGive = async (tx: Tx, roleId: string) =>
  found(
    (
      await tx
        .select({ permissions: roles.permissions })
        .from(roles)
        .where(eq(roles.id, roleId))
        .for('share')
    )[0],
    'role',
  );

/** The old rights a member moved before their import keeps, as a role of this name. */
interface OldRights {
  name: string;
  permissions: string[];
}

/**
 * Sets the member's one staff row and outlets, after locking it, so two assignments at once
 * leave one row. What it leaves must grant nothing the member setting it lacks
 * (`assertMayPlace`). The member is marked imported: core's old rights never replace this.
 */
const place = async (
  tx: Tx,
  member: PluginMember,
  input: z.infer<typeof Assign>,
  old: OldRights,
) => {
  const { userId, propertyId } = input;
  const fresh = await markImported(tx, member.orgId, userId);

  const [current] = await tx
    .select({ roleId: staff.roleId, propertyId: staff.propertyId })
    .from(staff)
    .where(eq(staff.userId, userId))
    .for('update');

  // Shared until commit, so a property deleted meanwhile is NOT_FOUND, not a foreign key error.
  if (propertyId !== null) await openProperty(tx, propertyId, 'share');

  const importing = fresh && !current?.roleId && old.permissions.length > 0;

  const kept = importing
    ? await importedRole(tx, member.orgId, old.name, old.permissions)
    : (current?.roleId ?? null);

  const roleId = input.roleId === undefined ? kept : input.roleId;
  const role = roleId === null ? null : await roleToGive(tx, roleId);
  const before = current && { ...current, outletIds: (await outletsOf(tx, [userId]))(userId) };

  // Left out, the outlets stay while the member stays in the same property.
  const outletIds = await outletsIn(
    tx,
    propertyId,
    input.outletIds ?? (before?.propertyId === propertyId ? before.outletIds : []),
  );

  await assertMayPlace(tx, member, {
    before,
    after: { roleId, propertyId, outletIds },
    actions: role?.permissions ?? [],
  });

  await tx.delete(staffOutlets).where(eq(staffOutlets.userId, userId));

  await tx
    .insert(staff)
    .values({ orgId: member.orgId, userId, roleId, propertyId })
    .onConflictDoUpdate({
      target: [staff.orgId, staff.userId],
      set: { roleId, propertyId, updatedAt: new Date() },
    });

  if (outletIds.length) {
    await tx
      .insert(staffOutlets)
      .values(outletIds.map((outletId) => ({ orgId: member.orgId, userId, outletId })));
  }

  const assigned = { userId, propertyId, roleId, outletIds };

  await recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: 'pms.staff.assigned',
    targetType: 'settings',
    targetId: userId,
    changes: assigned,
  });

  return assigned;
};

const assign = callsCore(PERMISSIONS.propertyManage)
  .use(acrossProperties)
  .route({
    summary:
      'Set where a member works (one property, or every property with null), their PMS role and the outlets they work at (none: every outlet there); not one’s own, nor a role granting what one lacks',
  })
  .input(Assign)
  .output(Assignment)
  .handler(async ({ input, context: { member } }) => {
    assertNotOwn(member, input.userId);

    const user = await coreUserOf(member.orgId, input.userId);

    if (!user) throw fail('NO_SUCH_MEMBER', 'Core has no such member in this organisation');

    const permissions =
      input.roleId === undefined ? await oldRightsOf(member.orgId, input.userId, user) : [];

    return withOrg(member.orgId, (tx) =>
      place(tx, member, input, { name: user.name, permissions }),
    );
  });

const unassign = writes(PERMISSIONS.propertyManage)
  .use(acrossProperties)
  .route({ summary: 'Take a member off PMS: their place, PMS role and outlets; not oneself' })
  .input(z.object({ userId: Id }))
  .output(z.object({ userId: z.string() }))
  .handler(async ({ input: { userId }, context: { member, tx } }) => {
    assertNotOwn(member, userId);

    await markImported(tx, member.orgId, userId);
    await tx.delete(staffOutlets).where(eq(staffOutlets.userId, userId));
    await tx.delete(staff).where(eq(staff.userId, userId));

    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'pms.staff.unassigned',
      targetType: 'settings',
      targetId: userId,
    });

    return { userId };
  });

export const staffProcedures = { list, assign, unassign };
