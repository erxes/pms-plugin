import { and, asc, eq, inArray, isNotNull } from 'drizzle-orm';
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

const Assignment = z.object({
  userId: z.string(),
  propertyId: z.string(),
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

/** The outlets a member is to work at: each must be in `propertyId` (`NOT_FOUND` otherwise). */
const outletsIn = async (tx: Tx, propertyId: string | null, outletIds: string[]) => {
  const wanted = [...new Set(outletIds)];

  if (!wanted.length) return wanted;

  const there = propertyId
    ? await tx
        .select({ id: outlets.id })
        .from(outlets)
        .where(and(eq(outlets.propertyId, propertyId), inArray(outlets.id, wanted)))
    : [];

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
  .route({ summary: 'List the members who work in one property, with that property' })
  .output(z.object({ items: z.array(Assignment) }))
  .handler(async ({ context: { tx } }) => {
    const rows = await tx
      .select({ userId: staff.userId, propertyId: staff.propertyId, roleId: staff.roleId })
      .from(staff)
      .where(isNotNull(staff.propertyId))
      .orderBy(asc(staff.userId));

    const outletIdsOf = await outletsOf(
      tx,
      rows.map((row) => row.userId),
    );

    return {
      items: rows.flatMap(({ userId, propertyId, roleId }) =>
        propertyId ? [{ userId, propertyId, roleId, outletIds: outletIdsOf(userId) }] : [],
      ),
    };
  });

const assign = writes(PERMISSIONS.propertyManage)
  .use(acrossProperties)
  .route({
    summary:
      'Set the one property a member works in, their PMS role and the outlets they work at (none: every outlet there), or take them off every property with null',
  })
  .input(
    z.object({
      userId: Id,
      propertyId: Id.nullable(),
      roleId: Id.nullable().optional(),
      outletIds: z.array(Id).max(100).optional(),
    }),
  )
  .output(
    z.object({
      userId: z.string(),
      propertyId: z.string().nullable(),
      roleId: z.string().nullable(),
      outletIds: z.array(z.string()),
    }),
  )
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
      input.outletIds === undefined && propertyId !== null && current?.propertyId === propertyId
        ? (await outletsOf(tx, [userId]))(userId)
        : [];

    const outletIds = await outletsIn(tx, propertyId, input.outletIds ?? kept);

    await tx.delete(staffOutlets).where(eq(staffOutlets.userId, userId));
    await tx.delete(staff).where(eq(staff.userId, userId));

    if (propertyId !== null) {
      await tx.insert(staff).values({ orgId: member.orgId, userId, roleId, propertyId });
    }

    if (propertyId !== null && outletIds.length) {
      await tx
        .insert(staffOutlets)
        .values(outletIds.map((outletId) => ({ orgId: member.orgId, userId, outletId })));
    }

    const assigned = { userId, propertyId, roleId: propertyId === null ? null : roleId, outletIds };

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

export const staffProcedures = { list, assign };
