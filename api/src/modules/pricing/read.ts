import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { PRICING_KINDS, PRICING_STATUSES, pricingRules } from '#/db/schema/pricing.ts';
import { partsIn } from '#/lib/dates.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { priceWithRule } from './evaluate.ts';
import { loadGuest } from './guest.ts';
import { firstPageTotal, Page, pageOf, pageOutput } from '#/lib/pagination.ts';
import { Day, Id, Money } from '#/lib/validation.ts';
import { type FilterFields, Narrow, narrowed } from '#/modules/listFilter.ts';
import { reads } from '#/orpc.ts';
import { inProperty, ofRecord, Within } from '#/modules/access/scope.ts';
import { loadRule, PricingRule, ruleColumns } from './model.ts';

const FILTER: FilterFields = {
  'subject.name': { expr: pricingRules.name, type: 'text' },
  'subject.kind': { expr: pricingRules.kind, type: 'select' },
  'subject.status': { expr: pricingRules.status, type: 'select' },
};

const list = reads(PERMISSIONS.rateManage)
  .use(inProperty())
  .route({ summary: 'List automatic pricing rules for a property, newest first' })
  .input(
    Page.extend(Narrow.shape).extend({
      propertyId: Id,
      kind: z.enum(PRICING_KINDS).optional(),
      status: z.enum(PRICING_STATUSES).optional(),
    }),
  )
  .output(pageOutput(PricingRule))
  .handler(async ({ input, context: { tx, member } }) => {
    const query = tx
      .select(ruleColumns)
      .from(pricingRules)
      .where(
        and(
          eq(pricingRules.propertyId, input.propertyId),
          input.kind ? eq(pricingRules.kind, input.kind) : undefined,
          input.status ? eq(pricingRules.status, input.status) : undefined,
          narrowed(input, { fields: FILTER, search: [pricingRules.name], userId: member.userId }),
          input.cursor
            ? sql`(${pricingRules.createdAt},${pricingRules.id}) < (select r.created_at,r.id from pms_pricing_rules r where r.id = ${input.cursor} and r.property_id = ${input.propertyId})`
            : undefined,
        ),
      );

    const total = await firstPageTotal(tx, input.cursor, query);

    const rows = await query
      .orderBy(desc(pricingRules.createdAt), desc(pricingRules.id))
      .limit(input.limit + 1);

    return { ...pageOf(rows, input.limit), ...total };
  });

const get = reads(PERMISSIONS.rateManage)
  .use(ofRecord('pricingRule'))
  .route({ summary: 'Get an automatic pricing rule and its eligibility conditions' })
  .input(Within.extend({ id: Id }))
  .output(PricingRule)
  .handler(({ input, context: { tx } }) => loadRule(tx, input.id));

const preview = reads(PERMISSIONS.rateManage)
  .use(ofRecord('pricingRule'))
  .route({
    summary:
      'Try a saved rule, including drafts, with sample order and checkout times; saves nothing',
  })
  .input(
    Within.extend({
      id: Id,
      unitPrice: Money,
      quantity: z.int().positive(),
      subtotal: Money,
      productId: Id.nullish(),
      categoryId: Id.nullish(),
      arrival: Day.nullish(),
      /** Try it for this guest: their tags, companies and segments count. */
      customerId: Id.nullish(),
      createdAt: z.iso.datetime({ offset: true }),
      checkoutAt: z.iso.datetime({ offset: true }),
    }),
  )
  .output(z.object({ unitPrice: Money, eligible: z.boolean() }))
  .handler(async ({ input: { propertyId: _property, ...input }, context: { tx, member } }) => {
    const rule = await loadRule(tx, input.id);
    const { timezone } = await loadProperty(tx, rule.propertyId);
    const guest = await loadGuest(member.orgId, input.customerId, [rule.settings]);

    const price = priceWithRule(
      rule.settings,
      {
        ...input,
        guest,
        createdAt: new Date(input.createdAt),
        checkoutAt: new Date(input.checkoutAt),
      },
      (at) => partsIn(timezone, at),
    );

    return { eligible: price !== null, unitPrice: price ?? input.unitPrice };
  });

export const readPricing = { list, get, preview };
