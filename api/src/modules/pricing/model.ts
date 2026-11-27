import { eq, getTableColumns } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import type { Tx } from '#/db/client.ts';
import { pricingRules } from '#/db/schema/pricing.ts';
import { found } from '#/lib/errors.ts';
import { PricingSettings } from './settings.ts';

const { orgId, ...ruleColumns } = getTableColumns(pricingRules);

export { ruleColumns };

export const PricingRule = createSelectSchema(pricingRules, { settings: PricingSettings }).omit({
  orgId: true,
});

export const loadRule = async (tx: Tx, id: string, lock = false) => {
  const query = tx.select(ruleColumns).from(pricingRules).where(eq(pricingRules.id, id));

  return found((await (lock ? query.for('update') : query))[0], 'price');
};
