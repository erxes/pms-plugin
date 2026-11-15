import { asc, eq, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, uniqueViolation } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { MEAL_PLANS, RATE_PLAN_STATUSES, ratePlans } from '#/db/schema/rates.ts';
import { reads, writes } from '#/orpc.ts';
import { loadProperty } from '../properties/properties.ts';
import { CancellationPolicy, Code, conflict, found, Id, invalid, Name, Text } from '../shared.ts';
import { loadRatePlan, ratePlanColumns } from './quote.ts';

export const RatePlan = createSelectSchema(ratePlans, {
  cancellationPolicy: CancellationPolicy,
}).omit({ orgId: true });

const Fields = z.object({
  code: Code,
  name: Name,
  description: Text.default(''),
  mealPlan: z.enum(MEAL_PLANS).default('room_only'),
  minStay: z.int().min(1).max(365).default(1),
  maxStay: z.int().min(1).max(365).nullable().default(null),
  depositPercent: z.int().min(0).max(100).default(0),
  cancellationPolicy: CancellationPolicy.default([]),
  parentId: Id.nullable().default(null),
  adjustPercent: z.number().min(-100).max(1000).default(0),
});

const codeTaken = (code: string) => (error: unknown) => {
  if (uniqueViolation(error) === 'pms_rate_plans_org_property_code_key') {
    throw conflict(`Another rate plan has the code ${code}`, { code: 'CODE_TAKEN' });
  }

  throw error;
};

interface Derivation {
  id?: string;
  propertyId: string;
  parentId?: string | null;
  minStay?: number;
  maxStay?: number | null;
}

const assertPlan = async (tx: Tx, plan: Derivation) => {
  if (plan.maxStay !== null && plan.maxStay !== undefined && plan.maxStay < (plan.minStay ?? 1)) {
    throw invalid('The longest stay must not be shorter than the shortest');
  }

  if (!plan.parentId) return;

  const parent = await loadRatePlan(tx, plan.parentId);

  if (parent.id === plan.id || parent.parentId || parent.propertyId !== plan.propertyId) {
    throw invalid('A plan derives from another plan of the same property that has its own prices');
  }
};

const list = reads(PERMISSIONS.view)
  .input(z.object({ propertyId: Id }))
  .output(z.object({ items: z.array(RatePlan.extend({ rates: z.int() })) }))
  .handler(async ({ input, context: { tx } }) => ({
    items: await tx
      .select({
        ...ratePlanColumns,
        rates: sql<number>`(select count(*)::int from pms_rates r where r.rate_plan_id = "pms_rate_plans"."id")`,
      })
      .from(ratePlans)
      .where(eq(ratePlans.propertyId, input.propertyId))
      .orderBy(asc(ratePlans.name)),
  }));

const get = reads(PERMISSIONS.view)
  .input(z.object({ id: Id }))
  .output(RatePlan)
  .handler(async ({ input, context: { tx } }) => loadRatePlan(tx, input.id));

const create = writes(PERMISSIONS.rateManage)
  .input(Fields.extend({ propertyId: Id }))
  .output(RatePlan)
  .handler(async ({ input, context: { tx, member } }) => {
    await loadProperty(tx, input.propertyId);
    await assertPlan(tx, input);

    const [saved] = await tx
      .insert(ratePlans)
      .values({ ...input, orgId: member.orgId, createdBy: member.userId })
      .returning(ratePlanColumns)
      .catch(codeTaken(input.code));

    return found(saved, 'The rate plan was not saved');
  });

const update = writes(PERMISSIONS.rateManage)
  .input(Fields.partial().extend({ id: Id }))
  .output(RatePlan)
  .handler(async ({ input: { id, ...fields }, context: { tx, member } }) => {
    const before = await loadRatePlan(tx, id);

    await assertPlan(tx, { ...before, ...fields });

    const [saved] = await tx
      .update(ratePlans)
      .set(fields)
      .where(eq(ratePlans.id, id))
      .returning(ratePlanColumns)
      .catch(codeTaken(fields.code ?? ''));

    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'pms.rate_plan.updated',
      targetType: 'rate_plan',
      targetId: id,
      targetLabel: before.name,
      changes: fields,
    });

    return found(saved, 'No such rate plan');
  });

const setStatus = writes(PERMISSIONS.ratePublish)
  .input(z.object({ id: Id, status: z.enum(RATE_PLAN_STATUSES) }))
  .output(RatePlan)
  .handler(async ({ input, context: { tx, member } }) => {
    const before = await loadRatePlan(tx, input.id);

    const [saved] = await tx
      .update(ratePlans)
      .set({ status: input.status })
      .where(eq(ratePlans.id, input.id))
      .returning(ratePlanColumns);

    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'pms.rate_plan.status_changed',
      targetType: 'rate_plan',
      targetId: before.id,
      targetLabel: before.name,
      changes: { from: before.status, to: input.status },
    });

    return found(saved, 'No such rate plan');
  });

export const ratePlanProcedures = { list, get, create, update, setStatus };
