import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { recordAudit } from '#/db/outbox.ts';
import { outlets } from '#/db/schema/restaurant.ts';
import { roles, staff, staffOutlets } from '#/db/schema/staff.ts';
import type { Tx } from '#/db/client.ts';
import { found } from '#/lib/errors.ts';
import { Id } from '#/lib/validation.ts';
import { openProperty } from '#/modules/properties/procedures/properties.ts';
import { reads, writes } from '#/orpc.ts';
import { acrossProperties } from '../scope.ts';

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
const list = reads(PERMISSIONS.propertyManage)
  .use(acrossProperties)
  .route({ summary: 'List the members PMS gives a place to work: a property or every one' })
  .output(z.object({ items: z.array(Assignment) }))
  .handler(async ({ context: { tx } }) => {
    const rows = await tx
      .select({ userId: staff.userId, propertyId: staff.propertyId, roleId: staff.roleId })
      .from(staff)
      .orderBy(asc(staff.userId));

    const outletIdsOf = await outletsOf(
      tx,
      rows.map((row) => row.userId),
    );

    return {
      items: rows.map((row) => ({ ...row, outletIds: outletIdsOf(row.userId) })),
    };
  });

const assign = writes(PERMISSIONS.propertyManage)
  .use(acrossProperties)
  .route({
    summary:
      'Set where a member works (one property, or every property with null), their PMS role and the outlets they work at (none: every outlet there)',
  })
  .input(
    z.object({
      userId: Id,
      propertyId: Id.nullable(),
      roleId: Id.nullable().optional(),
      outletIds: z.array(Id).max(100).optional(),
    }),
  )
  .output(Assignment)
  .handler(async ({ input, context: { member, tx } }) => {
    const { userId, propertyId } = input;

    const [current] = await tx
      .select({ roleId: staff.roleId, propertyId: staff.propertyId })
      .from(staff)
      .where(eq(staff.userId, userId))
      .limit(1);

    // Shared until commit, so a property deleted meanwhile is NOT_FOUND, not a foreign key error.
    if (propertyId !== null) await openProperty(tx, propertyId, 'share');

    const roleId = input.roleId === undefined ? (current?.roleId ?? null) : input.roleId;

    if (roleId !== null) {
      found((await tx.select({ id: roles.id }).from(roles).where(eq(roles.id, roleId)))[0], 'role');
    }

    // Left out, the outlets stay while the member stays in the same property.
    const kept =
      input.outletIds === undefined && current !== undefined && current.propertyId === propertyId
        ? (await outletsOf(tx, [userId]))(userId)
        : [];

    const outletIds = await outletsIn(tx, propertyId, input.outletIds ?? kept);

    await tx.delete(staffOutlets).where(eq(staffOutlets.userId, userId));
    await tx.delete(staff).where(eq(staff.userId, userId));

    await tx.insert(staff).values({ orgId: member.orgId, userId, roleId, propertyId });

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
  });

const unassign = writes(PERMISSIONS.propertyManage)
  .use(acrossProperties)
  .route({ summary: 'Take a member off PMS: their place, PMS role and outlets' })
  .input(z.object({ userId: Id }))
  .output(z.object({ userId: z.string() }))
  .handler(async ({ input: { userId }, context: { member, tx } }) => {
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
