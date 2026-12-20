import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type FilterFields, Narrow, narrowed } from '#/modules/listFilter.ts';
import { type Tx, uniqueViolation } from '#/db/client.ts';
import { publishChange, recordAudit } from '#/db/outbox.ts';
import { NO_SHOW_CHARGES, properties } from '#/db/schema/property.ts';
import { MEAL_PLANS, RATE_PLAN_STATUSES, ratePlans } from '#/db/schema/rates.ts';
import { needs, reads, writes } from '#/orpc.ts';
import { inProperty, ofRecord, Within } from '#/modules/access/scope.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import {
  CancellationPolicy,
  changesSomething,
  Code,
  Id,
  Name,
  NOTHING_TO_CHANGE,
  Text,
} from '#/lib/validation.ts';
import { DescribedTranslations } from '#/lib/translations.ts';
import { firstPageTotal, OptionalPage, pageOf, pageOutput } from '#/lib/pagination.ts';
import { loadRatePlan, ratePlanColumns } from '../services/quote.ts';
import { fail, found } from '#/lib/errors.ts';
import { assertPlanRoom } from '#/modules/access/services/limits.ts';
import { summary } from '#/manifest/summaries.ts';

export const RatePlan = createSelectSchema(ratePlans, {
  cancellationPolicy: CancellationPolicy,
  translations: DescribedTranslations,
}).omit({ orgId: true });

const Fields = z.object({
  code: Code,
  name: Name,
  description: Text.optional(),
  translations: DescribedTranslations.optional(),
  mealPlan: z.enum(MEAL_PLANS).optional(),
  minStay: z.int().min(1).max(365).optional(),
  maxStay: z.int().min(1).max(365).nullable().optional(),
  depositPercent: z.int().min(0).max(100).optional(),
  cancellationPolicy: CancellationPolicy.optional(),
  /** What a guest who never came pays on this plan; null follows the property's setting. */
  noShowCharge: z.enum(NO_SHOW_CHARGES).nullable().optional(),
  parentId: Id.nullable().optional(),
  adjustPercent: z.number().min(-100).max(1000).optional(),
});

const codeTaken = (code: string) => (error: unknown) => {
  if (uniqueViolation(error) === 'pms_rate_plans_org_property_code_key') {
    throw fail('TAKEN', `Another rate plan has the code ${code}`, { field: 'code' });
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
    throw fail('MIN_STAY_ABOVE_MAX', 'The longest stay must not be shorter than the shortest');
  }

  if (!plan.parentId) return;

  const parent = await loadRatePlan(tx, plan.parentId);

  if (parent.propertyId !== plan.propertyId)
    throw fail('WRONG_PROPERTY', 'That rate plan is in another property', { field: 'parentId' });

  if (parent.id === plan.id || parent.parentId) {
    throw fail(
      'INVALID_PARENT',
      'A plan derives from another plan of the same property that has its own prices',
    );
  }

  const derived = plan.id ? await tx.$count(ratePlans, eq(ratePlans.parentId, plan.id)) : 0;

  if (derived) {
    throw fail('INVALID_PARENT', 'Other plans derive from this one, so it keeps its own prices');
  }
};

const FILTER: FilterFields = {
  'subject.name': { expr: ratePlans.name, type: 'text' },
  'subject.code': { expr: ratePlans.code, type: 'text' },
  'subject.status': { expr: ratePlans.status, type: 'select' },
  'subject.mealPlan': { expr: ratePlans.mealPlan, type: 'select' },
  'subject.minStay': { expr: ratePlans.minStay, type: 'number' },
  'subject.depositPercent': { expr: ratePlans.depositPercent, type: 'number' },
};

const list = reads(PERMISSIONS.view)
  .use(inProperty())
  .route({
    summary: "List a property's rate plans with their price count and property name; search",
  })
  .input(Narrow.extend({ propertyId: Id }).extend(OptionalPage.shape))
  .output(
    pageOutput(RatePlan.extend({ rates: z.int(), propertyName: z.string() })).partial({
      nextCursor: true,
    }),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    const paged = input.limit !== undefined || input.cursor !== undefined;

    const query = tx
      .select({
        ...ratePlanColumns,
        propertyName: properties.name,
        rates: sql<number>`(select count(*)::int from pms_rates r where r.rate_plan_id = "pms_rate_plans"."id")`,
      })
      .from(ratePlans)
      .innerJoin(properties, eq(properties.id, ratePlans.propertyId))
      .where(
        and(
          eq(ratePlans.propertyId, input.propertyId),
          input.cursor
            ? sql`(${ratePlans.createdAt}, ${ratePlans.id}) < (select r.created_at, r.id from pms_rate_plans r where r.id = ${input.cursor})`
            : undefined,
          narrowed(input, {
            fields: FILTER,
            search: [ratePlans.name, ratePlans.code],
            userId: member.userId,
          }),
        ),
      );

    if (!paged) return { items: await query.orderBy(asc(properties.name), asc(ratePlans.name)) };

    const limit = input.limit ?? 50;
    const total = await firstPageTotal(tx, input.cursor, query);

    const rows = await query
      .orderBy(desc(ratePlans.createdAt), desc(ratePlans.id))
      .limit(limit + 1);

    return { ...pageOf(rows, limit), ...total };
  });

const get = reads(PERMISSIONS.view)
  .use(ofRecord('ratePlan'))
  .route({ summary: 'Get one rate plan by id' })
  .input(Within.extend({ id: Id }))
  .output(RatePlan)
  .handler(async ({ input, context: { tx } }) => loadRatePlan(tx, input.id));

const create = writes(PERMISSIONS.rateManage)
  .use(inProperty())
  .route({
    summary:
      'Create a rate plan for a property: stay limits in nights, deposit %, no-show charge, or derived from a parent by a %; it starts active when the member may publish rates, otherwise draft',
  })
  .input(Fields.extend({ propertyId: Id, status: z.enum(RATE_PLAN_STATUSES).optional() }))
  .output(RatePlan)
  .handler(async ({ input, context: { tx, member } }) => {
    await loadProperty(tx, input.propertyId);
    await assertPlan(tx, input);

    const status = input.status ?? (member.can(PERMISSIONS.ratePublish) ? 'active' : 'draft');

    if (status !== 'draft') needs(member, PERMISSIONS.ratePublish, 'create an active rate plan');

    await assertPlanRoom(tx, member, 'rate_plan');

    const [saved] = await tx
      .insert(ratePlans)
      .values({ ...input, status, orgId: member.orgId, createdBy: member.userId })
      .returning(ratePlanColumns)
      .catch(codeTaken(input.code));

    const plan = found(saved, 'rate_plan');

    await publishChange(tx, member, {
      entityType: 'rate_plan',
      entityId: plan.id,
      summary: summary('{{name}} was added', { name: plan.name }),
    });

    return plan;
  });

const update = writes(PERMISSIONS.rateManage)
  .use(ofRecord('ratePlan'))
  .route({
    summary:
      "Edit a rate plan's code, name, meal plan, stay limits in nights, deposit %, cancellation, no-show charge or parent",
  })
  .input(
    Fields.partial()
      .extend(Within.shape)
      .extend({ id: Id })
      .refine(changesSomething('id', 'propertyId'), NOTHING_TO_CHANGE),
  )
  .output(RatePlan)
  .handler(async ({ input: { id, propertyId: _property, ...fields }, context: { tx, member } }) => {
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

    await publishChange(tx, member, {
      entityType: 'rate_plan',
      entityId: id,
      summary: summary('{{name}} was changed', { name: before.name }),
      changes: fields,
    });

    return found(saved, 'rate_plan');
  });

const setStatus = writes(PERMISSIONS.ratePublish)
  .use(ofRecord('ratePlan'))
  .route({ summary: 'Set a rate plan to draft, active or inactive' })
  .input(Within.extend({ id: Id, status: z.enum(RATE_PLAN_STATUSES) }))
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

    await publishChange(tx, member, {
      entityType: 'rate_plan',
      entityId: before.id,
      summary: summary(`{{name}} is now ${input.status}`, { name: before.name }),
      changes: { status: input.status },
    });

    return found(saved, 'rate_plan');
  });

export const ratePlanProcedures = { list, get, create, update, setStatus };
