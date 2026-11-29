import type { Restriction } from '@/rates/types/restriction.ts';

type Limits = Pick<
  Restriction,
  'stopSell' | 'closedToArrival' | 'closedToDeparture' | 'minStay' | 'maxStay'
>;

/** One thing a restriction refuses, ready to be put in words. */
export type Rule =
  | { kind: 'stopSell' | 'closedToArrival' | 'closedToDeparture' }
  | { kind: 'minStay' | 'maxStay' | 'stayExactly'; nights: number }
  | { kind: 'stayBetween'; min: number; max: number };

const stayRule = (min: number | null, max: number | null): Rule | null => {
  if (min !== null && max !== null) {
    return min === max ? { kind: 'stayExactly', nights: min } : { kind: 'stayBetween', min, max };
  }

  if (min !== null) return { kind: 'minStay', nights: min };

  if (max !== null) return { kind: 'maxStay', nights: max };

  return null;
};

/** What a restriction refuses, in the order a member reads it; empty when it refuses nothing. */
export const rulesOf = (limits: Limits): Rule[] => {
  const closed = (['stopSell', 'closedToArrival', 'closedToDeparture'] as const)
    .filter((kind) => limits[kind])
    .map((kind) => ({ kind }));

  const stay = stayRule(limits.minStay, limits.maxStay);

  return stay ? [...closed, stay] : closed;
};
