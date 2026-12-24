import { asc, eq, isNotNull } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { recordAudit } from '#/db/outbox.ts';
import { staff } from '#/db/schema/staff.ts';
import { Id } from '#/lib/validation.ts';
import { openProperty } from '#/modules/properties/procedures/properties.ts';
import { reads, writes } from '#/orpc.ts';
import { acrossProperties } from '../scope.ts';

const Assignment = z.object({ userId: z.string(), propertyId: z.string() });

// Who works where is decided across every property, by a member who works in every one.
const list = reads(PERMISSIONS.propertyManage)
  .use(acrossProperties)
  .route({ summary: 'List the members who work in one property, with that property' })
  .output(z.object({ items: z.array(Assignment) }))
  .handler(async ({ context: { tx } }) => {
    const rows = await tx
      .select({ userId: staff.userId, propertyId: staff.propertyId })
      .from(staff)
      .where(isNotNull(staff.propertyId))
      .orderBy(asc(staff.userId));

    return {
      items: rows.flatMap(({ userId, propertyId }) => (propertyId ? [{ userId, propertyId }] : [])),
    };
  });

const assign = writes(PERMISSIONS.propertyManage)
  .use(acrossProperties)
  .route({
    summary: 'Set the one property a member works in, or take them off every property with null',
  })
  .input(z.object({ userId: Id, propertyId: Id.nullable() }))
  .output(z.object({ userId: z.string(), propertyId: z.string().nullable() }))
  .handler(async ({ input: { userId, propertyId }, context: { member, tx } }) => {
    const [current] = await tx
      .select({ roleId: staff.roleId })
      .from(staff)
      .where(eq(staff.userId, userId))
      .limit(1);

    // Shared until commit, so a property deleted meanwhile is NOT_FOUND, not a foreign key error.
    if (propertyId !== null) await openProperty(tx, propertyId, 'share');

    await tx.delete(staff).where(eq(staff.userId, userId));

    if (propertyId !== null) {
      await tx
        .insert(staff)
        .values({ orgId: member.orgId, userId, roleId: current?.roleId ?? null, propertyId });
    }

    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'pms.staff.assigned',
      targetType: 'settings',
      targetId: userId,
      changes: { userId, propertyId },
    });

    return { userId, propertyId };
  });

export const staffProcedures = { list, assign };
