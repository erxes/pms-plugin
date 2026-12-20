import type { PluginMember } from '@erxes/plugin-sdk';
import { asc, eq } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishChange, recordAudit } from '#/db/outbox.ts';
import { rates } from '#/db/schema/rates.ts';
import { reads, writes } from '#/orpc.ts';
import { ofRecord, Within } from '#/modules/access/scope.ts';
import { loadRoomType } from '#/modules/properties/procedures/roomTypes.ts';
import { Day, Id, Money, Weekdays } from '#/lib/validation.ts';
import { loadRatePlan, type RatePlanRow, rateRuleColumns } from '../services/quote.ts';
import { fail, found } from '#/lib/errors.ts';
import { summary } from '#/manifest/summaries.ts';

const Rate = createSelectSchema(rates).omit({ orgId: true });

const Fields = z.object({
  roomTypeId: Id,
  amount: Money,
  extraAdult: Money.default(0),
  extraChild: Money.default(0),
  dateFrom: Day.nullable().default(null),
  dateTo: Day.nullable().default(null),
  daysOfWeek: Weekdays.nullable().default(null),
});

type Fields = z.infer<typeof Fields>;

const assertRule = async (tx: Tx, plan: RatePlanRow, rule: Fields) => {
  if (plan.parentId)
    throw fail('PARENT_PRICES', `${plan.name} takes its prices from the plan it derives from`);

  if (rule.dateFrom && rule.dateTo && rule.dateTo < rule.dateFrom) {
    throw fail('ENDS_BEFORE_START', 'The season must end on or after the day it starts');
  }

  const type = await loadRoomType(tx, rule.roomTypeId);

  if (type.propertyId !== plan.propertyId)
    throw fail('WRONG_PROPERTY', 'That room type is in another property', { field: 'roomTypeId' });
};

const audit = async (
  tx: Tx,
  member: PluginMember,
  plan: RatePlanRow,
  changes: Record<string, unknown>,
) => {
  await recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: 'pms.rate.changed',
    targetType: 'rate_plan',
    targetId: plan.id,
    targetLabel: plan.name,
    changes,
  });

  await publishChange(tx, member, {
    entityType: 'rate_plan',
    entityId: plan.id,
    summary: summary('Prices of {{plan}} were changed', { plan: plan.name }),
    changes,
  });
};

const loadRate = async (tx: Tx, id: string) =>
  found((await tx.select(rateRuleColumns).from(rates).where(eq(rates.id, id)))[0], 'price');

const list = reads(PERMISSIONS.view)
  .use(ofRecord('ratePlan', 'ratePlanId'))
  .route({
    summary:
      "List a rate plan's nightly prices per room type, with seasons and weekdays; amounts in minor units",
  })
  .input(Within.extend({ ratePlanId: Id }))
  .output(z.object({ items: z.array(Rate) }))
  .handler(async ({ input, context: { tx } }) => ({
    items: await tx
      .select(rateRuleColumns)
      .from(rates)
      .where(eq(rates.ratePlanId, input.ratePlanId))
      .orderBy(asc(rates.roomTypeId), asc(rates.dateFrom), asc(rates.createdAt)),
  }));

const create = writes(PERMISSIONS.rateManage)
  .use(ofRecord('ratePlan', 'ratePlanId'))
  .route({
    summary:
      'Add a nightly price in minor units to a plan for a room type, optional YYYY-MM-DD season and weekdays 0=Sun',
  })
  .input(Fields.extend(Within.shape).extend({ ratePlanId: Id }))
  .output(Rate)
  .handler(async ({ input: { propertyId: _property, ...input }, context: { tx, member } }) => {
    const plan = await loadRatePlan(tx, input.ratePlanId);

    await assertRule(tx, plan, input);

    const [saved] = await tx
      .insert(rates)
      .values({ ...input, orgId: member.orgId })
      .returning(rateRuleColumns);

    await audit(tx, member, plan, { added: input });

    return found(saved, 'price');
  });

const update = writes(PERMISSIONS.rateManage)
  .use(ofRecord('rate'))
  .route({
    summary:
      'Replace a nightly price: amount and extras in minor units, YYYY-MM-DD season and weekdays 0=Sun',
  })
  .input(Fields.extend(Within.shape).extend({ id: Id }))
  .output(Rate)
  .handler(async ({ input: { id, propertyId: _property, ...fields }, context: { tx, member } }) => {
    const before = await loadRate(tx, id);
    const plan = await loadRatePlan(tx, before.ratePlanId);

    await assertRule(tx, plan, fields);

    const [saved] = await tx
      .update(rates)
      .set(fields)
      .where(eq(rates.id, id))
      .returning(rateRuleColumns);

    await audit(tx, member, plan, { before, after: fields });

    return found(saved, 'price');
  });

const remove = writes(PERMISSIONS.rateManage)
  .use(ofRecord('rate'))
  .route({ summary: 'Delete one nightly price from a rate plan; irreversible' })
  .input(Within.extend({ id: Id }))
  .output(z.object({ id: z.string() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const before = await loadRate(tx, input.id);

    await tx.delete(rates).where(eq(rates.id, before.id));
    await audit(tx, member, await loadRatePlan(tx, before.ratePlanId), { removed: before });

    return { id: before.id };
  });

export const rateProcedures = { list, create, update, remove };
