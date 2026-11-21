import type { Tier, Row } from '@/rates/types/policy.ts';

export const numberOf = (value: FormDataEntryValue | undefined) =>
  typeof value === 'string' && value.trim() ? Number.parseInt(value, 10) : 0;

export const policyOf = (form: FormData): Tier[] => {
  const penalties = form.getAll('penaltyPercent');

  return form.getAll('withinDays').map((days, index) => ({
    withinDays: numberOf(days),
    penaltyPercent: numberOf(penalties[index]),
  }));
};

export const nextTier = (rows: Row[]): Tier => {
  const longest = Math.max(-1, ...rows.map((row) => row.withinDays));

  return longest < 0
    ? { withinDays: 1, penaltyPercent: 100 }
    : { withinDays: longest + 7, penaltyPercent: 50 };
};
