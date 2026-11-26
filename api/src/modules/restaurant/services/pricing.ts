import { priced } from '#/modules/folios/procedures/charges.ts';
import { type Charge, SYSTEM_SOURCES } from '#/modules/folios/models/model.ts';
import type { Rules } from '#/modules/properties/procedures/properties.ts';

interface Line {
  id: string;
  name: string;
  productId: string;
  quantity: number;
  unitPrice: number;
}

interface Priceable {
  id: string;
  discount: number;
  discountReason: string;
}

/**
 * The folio lines a check posts at the property's tax: each of its lines, then its discount off
 * them. What the check is due is what they add up to, so the bill shows what the folio will owe.
 */
export const chargesOf = (
  rules: Pick<Rules, 'taxPercent' | 'taxIncluded' | 'today'>,
  check: Priceable,
  lines: Line[],
): Charge[] => [
  ...lines.map((line) => ({
    kind: 'service' as const,
    description: line.name,
    productId: line.productId,
    serviceDate: rules.today,
    sourceType: SYSTEM_SOURCES.checkLine,
    sourceId: line.id,
    ...priced(rules, line.quantity, line.unitPrice),
  })),
  ...(check.discount > 0
    ? [
        {
          kind: 'discount' as const,
          description: check.discountReason ? `Discount: ${check.discountReason}` : 'Discount',
          serviceDate: rules.today,
          sourceType: SYSTEM_SOURCES.discount,
          sourceId: check.id,
          ...priced(rules, 1, -check.discount),
        },
      ]
    : []),
];

/** The tax in what a check's lines post, and what they add up to with it. */
export const dueOf = (charges: Charge[]) => ({
  tax: charges.reduce((sum, charge) => sum + (charge.taxAmount ?? 0), 0),
  due: charges.reduce((sum, charge) => sum + charge.amount, 0),
});
