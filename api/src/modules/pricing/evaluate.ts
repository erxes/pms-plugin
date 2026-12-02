import { and, eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { pricingRules } from '#/db/schema/pricing.ts';
import { properties } from '#/db/schema/property.ts';
import { daysBetween, partsIn } from '#/lib/dates.ts';
import { found } from '#/lib/errors.ts';
import { type Guest, isFor } from './guest.ts';
import { matchesSchedule } from './schedule.ts';
import type { PricingSettings } from './settings.ts';

type SaleKind = typeof pricingRules.$inferSelect.kind;

interface Line {
  unitPrice: number;
  quantity: number;
  subtotal: number;
  productId?: string | null;
  categoryId?: string | null;
  /** The arrival day of a room stay; a book-ahead rule needs it. */
  arrival?: string | null;
  /** Who the price is for; a rule for some guests needs it. */
  guest?: Guest | null;
  createdAt: Date;
  checkoutAt: Date;
}

/** A quote uses one active rule set for every line. Reuse wall clocks across the basket. */
export const loadPricing = async (tx: Tx, propertyId: string, kind: SaleKind) => {
  const rows = await tx
    .select({ timezone: properties.timezone, settings: pricingRules.settings })
    .from(properties)
    .leftJoin(
      pricingRules,
      and(
        eq(pricingRules.propertyId, properties.id),
        eq(pricingRules.currency, properties.currency),
        eq(pricingRules.kind, kind),
        eq(pricingRules.status, 'active'),
      ),
    )
    .where(eq(properties.id, propertyId));

  const { timezone } = found(rows[0], 'property');
  const clocks = new Map<number, ReturnType<typeof partsIn>>();

  const clock = (at: Date) => {
    const key = at.getTime();
    const cached = clocks.get(key);

    if (cached) return cached;

    const local = partsIn(timezone, at);
    clocks.set(key, local);

    return local;
  };

  return { timezone, rules: rows.flatMap(({ settings }) => (settings ? [settings] : [])), clock };
};

const matchesLine = (rule: PricingSettings, line: Line) =>
  line.subtotal >= rule.minSubtotal &&
  (rule.quantityMode === 'exact'
    ? line.quantity === rule.quantity
    : line.quantity >= rule.quantity) &&
  (!rule.categoryId || line.categoryId === rule.categoryId) &&
  (!rule.productIds.length || (!!line.productId && rule.productIds.includes(line.productId))) &&
  (!line.productId || !rule.excludedProductIds.includes(line.productId)) &&
  isFor(rule, line.guest);

const discountFor = (rule: PricingSettings, { unitPrice, quantity }: Line) => {
  let discount: number;

  switch (rule.method) {
    case 'fixed':
      discount = Math.max(0, unitPrice - rule.value);
      break;
    case 'amount':
      discount = Math.min(unitPrice, rule.value);
      break;
    case 'percent':
      discount = Math.floor((unitPrice * Math.round(rule.value * 100)) / 10_000);
      break;
  }

  if (rule.quantityMode !== 'every') return discount;

  // Only complete groups earn the discount. Spread it over all units at whole minor units.
  const covered = quantity - (quantity % rule.quantity);

  return Number((BigInt(discount) * BigInt(covered)) / BigInt(quantity));
};

/** Days ahead count from the booking day in the property's timezone to the arrival day. */
const bookedAhead = (
  rule: PricingSettings,
  line: Line,
  clock: (at: Date) => ReturnType<typeof partsIn>,
) =>
  !rule.minDaysAhead ||
  (!!line.arrival && daysBetween(clock(line.createdAt).day, line.arrival) >= rule.minDaysAhead);

/** null means this rule does not apply; an eligible fixed price may equal the base price. */
export const priceWithRule = (
  rule: PricingSettings,
  line: Line,
  clock: (at: Date) => ReturnType<typeof partsIn>,
) =>
  matchesLine(rule, line) && bookedAhead(rule, line, clock) && matchesSchedule(rule, line, clock)
    ? line.unitPrice - discountFor(rule, line)
    : null;

/** Competing automatic rules all start at the original price, so only the best is charged. */
export const unitPriceFor = (context: Awaited<ReturnType<typeof loadPricing>>, line: Line) =>
  context.rules.reduce(
    (price, rule) => Math.min(price, priceWithRule(rule, line, context.clock) ?? line.unitPrice),
    line.unitPrice,
  );
