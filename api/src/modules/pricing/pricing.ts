import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { PRICING_KINDS, PRICING_STATUSES, pricingRules } from '#/db/schema/pricing.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { found } from '#/lib/errors.ts';
import { changesSomething, Id, Name, NOTHING_TO_CHANGE } from '#/lib/validation.ts';
import { needs, writes } from '#/orpc.ts';
import { inProperty, ofRecord, Within } from '#/modules/access/scope.ts';
import { forSomeGuests } from './guest.ts';
import { loadRule, PricingRule, ruleColumns } from './model.ts';
import { readPricing } from './read.ts';
import { PricingSettings } from './settings.ts';
import { removeNotesOf } from '#/modules/notes/services/notes.ts';

const Fields = z.object({ name: Name, kind: z.enum(PRICING_KINDS), settings: PricingSettings });

const checkScope = ({ kind, settings }: Pick<z.infer<typeof Fields>, 'kind' | 'settings'>) => {
  if (settings.categoryId && kind !== 'restaurant') {
    throw new ORPCError('BAD_REQUEST', {
      message: 'Menu categories apply only to restaurant pricing rules',
    });
  }

  if (forSomeGuests(settings) && kind !== 'room') {
    throw new ORPCError('BAD_REQUEST', {
      message: 'Customers, tags, companies and segments apply only to room pricing rules',
    });
  }

  if (settings.minDaysAhead && kind !== 'room') {
    throw new ORPCError('BAD_REQUEST', {
      message: 'Booking ahead applies only to room pricing rules',
    });
  }
};

const audit = (
  tx: Tx,
  member: PluginMember,
  rule: z.infer<typeof PricingRule>,
  change: 'created' | 'updated' | 'removed',
) =>
  recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: `pms.pricing_rule.${change}`,
    targetType: 'property',
    targetId: rule.propertyId,
    targetLabel: rule.name,
    changes: {
      pricingRuleId: rule.id,
      kind: rule.kind,
      status: rule.status,
      settings: rule.settings,
    },
  });

const create = writes(PERMISSIONS.rateManage)
  .use(inProperty())
  .route({ summary: 'Create a draft rule in the currency of its property' })
  .input(Fields.extend({ propertyId: Id }))
  .output(PricingRule)
  .handler(async ({ input, context: { tx, member } }) => {
    checkScope(input);
    const property = await loadProperty(tx, input.propertyId, 'share');

    const rule = found(
      (
        await tx
          .insert(pricingRules)
          .values({ ...input, currency: property.currency, orgId: member.orgId })
          .returning(ruleColumns)
      )[0],
      'price',
    );

    await audit(tx, member, rule, 'created');

    return rule;
  });

const update = writes(PERMISSIONS.rateManage)
  .use(ofRecord('pricingRule'))
  .route({
    summary:
      'Edit a rule, activate it, return it to draft or archive it; published changes require rate publishing permission',
  })
  .input(
    Fields.partial()
      .extend(Within.shape)
      .extend({ id: Id, status: z.enum(PRICING_STATUSES).optional() })
      .refine(changesSomething('id', 'propertyId'), NOTHING_TO_CHANGE),
  )
  .output(PricingRule)
  .handler(async ({ input: { id, propertyId: _property, ...fields }, context: { tx, member } }) => {
    const before = await loadRule(tx, id, true);

    if (before.status === 'active' || fields.status === 'active' || fields.status === 'archived') {
      needs(member, PERMISSIONS.ratePublish, 'publish or archive a pricing rule');
    }

    checkScope({ ...before, ...fields });

    const rule = found(
      (
        await tx
          .update(pricingRules)
          .set(fields)
          .where(eq(pricingRules.id, id))
          .returning(ruleColumns)
      )[0],
      'price',
    );

    await audit(tx, member, rule, 'updated');

    return rule;
  });

const remove = writes(PERMISSIONS.rateManage)
  .use(ofRecord('pricingRule'))
  .route({
    summary:
      'Delete an automatic pricing rule; deleting an active rule requires rate publishing permission',
  })
  .input(Within.extend({ id: Id }))
  .output(z.object({ id: Id }))
  .handler(async ({ input, context: { tx, member } }) => {
    const rule = await loadRule(tx, input.id, true);

    if (rule.status === 'active')
      needs(member, PERMISSIONS.ratePublish, 'remove a published pricing rule');
    await tx.delete(pricingRules).where(eq(pricingRules.id, rule.id));
    await removeNotesOf(tx, 'pricing_rule', [rule.id]);
    await audit(tx, member, rule, 'removed');

    return { id: rule.id };
  });

export const pricingProcedures = { ...readPricing, create, update, remove };
