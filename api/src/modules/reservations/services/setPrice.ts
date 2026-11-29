import type { PriceSnapshot } from '#/db/schema/reservations.ts';
import type { RatePlanRow } from '#/modules/rates/services/quote.ts';

export interface Night {
  date: string;
  amount: number;
}

/** Spreads an amount over nights in equal shares, the remainder on the last night. */
export const spread = (amount: number, days: string[]): Night[] => {
  const each = Math.floor(amount / days.length);

  return days.map((date, index) => ({
    date,
    amount: index === days.length - 1 ? amount - each * index : each,
  }));
};

/**
 * A price another system set, an import or an OTA, kept as the snapshot PMS would have quoted
 * under the stay's rate plan. The amounts already hold any tax.
 */
export const setPrice = (
  plan: RatePlanRow,
  set: { nights: Night[]; discount: number; quotedAt: Date },
): PriceSnapshot => {
  const roomTotal = set.nights.reduce((sum, night) => sum + night.amount, 0);

  return {
    ratePlanId: plan.id,
    ratePlanCode: plan.code,
    ratePlanName: plan.name,
    mealPlan: plan.mealPlan,
    nights: set.nights.map(({ date, amount }) => ({ date, rateId: '', price: amount, tax: 0 })),
    roomTotal,
    discount: set.discount,
    taxPercent: 0,
    taxIncluded: true,
    tax: 0,
    total: roomTotal - set.discount,
    quotedAt: set.quotedAt.toISOString(),
  };
};
