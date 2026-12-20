import type { PluginMember } from '@erxes/plugin-sdk';
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { publishChange, recordAudit } from '#/db/outbox.ts';
import { ratePlans, rates } from '#/db/schema/rates.ts';
import { found } from '#/lib/errors.ts';
import { assertPlanRoom } from '#/modules/access/services/limits.ts';
import { summary } from '#/manifest/summaries.ts';

/**
 * The plan a new room type's first price goes in: the property's oldest plan with its own prices,
 * an active one first, or a new active Standard plan when the property has none.
 */
const planFor = async (tx: Tx, member: PluginMember, propertyId: string) => {
  const [plan] = await tx
    .select({ id: ratePlans.id, name: ratePlans.name })
    .from(ratePlans)
    .where(and(eq(ratePlans.propertyId, propertyId), isNull(ratePlans.parentId)))
    .orderBy(desc(sql`${ratePlans.status} = 'active'`), asc(ratePlans.createdAt))
    .limit(1);

  if (plan) return plan;

  await assertPlanRoom(tx, member, 'rate_plan');

  const [saved] = await tx
    .insert(ratePlans)
    .values({
      orgId: member.orgId,
      propertyId,
      code: 'STD',
      name: 'Standard',
      status: 'active',
      createdBy: member.userId,
    })
    .returning({ id: ratePlans.id, name: ratePlans.name });

  const created = found(saved, 'rate_plan');

  await publishChange(tx, member, {
    entityType: 'rate_plan',
    entityId: created.id,
    summary: summary('{{name}} was added', { name: created.name }),
  });

  return created;
};

/** Gives a new room type its nightly price, in minor units, all year round. */
export const addOpeningPrice = async (
  tx: Tx,
  member: PluginMember,
  room: { propertyId: string; roomTypeId: string },
  amount: number,
) => {
  const plan = await planFor(tx, member, room.propertyId);
  const added = { roomTypeId: room.roomTypeId, amount };

  await tx.insert(rates).values({ ...added, ratePlanId: plan.id, orgId: member.orgId });

  await recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: 'pms.rate.changed',
    targetType: 'rate_plan',
    targetId: plan.id,
    targetLabel: plan.name,
    changes: { added },
  });

  await publishChange(tx, member, {
    entityType: 'rate_plan',
    entityId: plan.id,
    summary: summary('Prices of {{plan}} were changed', { plan: plan.name }),
    changes: { added },
  });
};
