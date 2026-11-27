import type { GuestOrderLine } from '#/db/schema/guestOrders.ts';
import { priced } from '#/modules/folios/procedures/charges.ts';
import { type Charge, SYSTEM_SOURCES } from '#/modules/folios/models/model.ts';
import type { Rules } from '#/modules/properties/procedures/properties.ts';
import { taxOn } from '#/modules/rates/utils/pricing.ts';

export type CheckChargeLine = Pick<
  GuestOrderLine,
  'name' | 'productId' | 'quantity' | 'unitPrice' | 'charge'
> & { id: string };

interface Priceable {
  id: string;
  discount: number;
  discountReason: string;
}

const lineCharge = (
  rules: Pick<Rules, 'taxPercent' | 'taxIncluded' | 'today'>,
  line: CheckChargeLine,
) => ({
  kind: 'service' as const,
  description: line.name,
  productId: line.productId,
  serviceDate: rules.today,
  sourceType: SYSTEM_SOURCES.checkLine,
  sourceId: line.id,
  quantity: line.quantity,
  unitPrice: line.unitPrice,
  ...(line.charge ?? priced(rules, line.quantity, line.unitPrice)),
});

/**
 * The folio lines a check posts at the property's tax: each of its lines, then its discount off
 * them. Each line's tax is rounded on its own, so the discount carries the rest: the check's tax is
 * the tax on what is left after the discount, and a check comped whole comes to exactly 0. What
 * the check is due is what they add up to, so the bill shows what the folio will owe.
 */
export const chargesOf = (
  rules: Pick<Rules, 'taxPercent' | 'taxIncluded' | 'today'>,
  check: Priceable,
  lines: CheckChargeLine[],
): Charge[] => {
  const charges = lines.map((line) => lineCharge(rules, line));

  if (check.discount <= 0) return charges;

  const subtotal = charges.reduce((sum, charge) => sum + charge.quantity * charge.unitPrice, 0);
  const lineTax = charges.reduce((sum, charge) => sum + charge.taxAmount, 0);
  const taxAmount = taxOn(subtotal - check.discount, rules.taxPercent, rules.taxIncluded) - lineTax;

  return [
    ...charges,
    {
      kind: 'discount',
      description: check.discountReason ? `Discount: ${check.discountReason}` : 'Discount',
      serviceDate: rules.today,
      sourceType: SYSTEM_SOURCES.discount,
      sourceId: check.id,
      quantity: 1,
      unitPrice: -check.discount,
      taxAmount,
      amount: rules.taxIncluded ? -check.discount : taxAmount - check.discount,
    },
  ];
};

/** The tax in what a check's lines post, and what they add up to with it. */
export const dueOf = (charges: Charge[]) => ({
  tax: charges.reduce((sum, charge) => sum + (charge.taxAmount ?? 0), 0),
  due: charges.reduce((sum, charge) => sum + charge.amount, 0),
});
