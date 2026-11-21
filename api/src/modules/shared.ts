import { z } from 'zod';

export const Id = z.string().trim().min(1).max(100);
export const Name = z.string().trim().min(1).max(200);

export const Code = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,29}$/, 'up to 30 letters, digits, - or _');

export const Text = z.string().trim().max(5000);
export const Short = z.string().trim().max(200);
export const Email = z.union([z.email(), z.literal('')]);
export const Labels = z.array(z.string().trim().min(1).max(100)).max(50);

/** The largest amount a line, a price or a payment holds, in the currency's smallest unit. */
export const MAX_MONEY = 1_000_000_000_00;

export const Money = z.int().min(0).max(MAX_MONEY);

/** True when `value` has at most `places` decimals, allowing for float noise (0.1 + 0.2). */
export const hasDecimals = (places: number) => (value: number) => {
  const scaled = value * 10 ** places;

  return Math.abs(scaled - Math.round(scaled)) < 1e-6;
};

export const Percent = z.number().min(0).max(100).refine(hasDecimals(2), 'at most 2 decimals');

export const Currency = z
  .string()
  .trim()
  .regex(/^[A-Z]{3}$/, 'an ISO 4217 code such as MNT or USD');

export const Day = z.iso.date();

export const TimeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'HH:MM');

export const IdempotencyKey = z.string().trim().min(8).max(200);

export const CancellationPolicy = z
  .array(
    z.object({
      withinDays: z.int().min(0).max(3650),
      penaltyPercent: z.int().min(0).max(100),
    }),
  )
  .max(20)
  .transform((tiers) => tiers.toSorted((a, b) => a.withinDays - b.withinDays));

const PageLimit = z.int().min(1).max(200);

export const OptionalPage = z.object({
  cursor: z.string().optional(),
  limit: PageLimit.optional(),
});

export const Page = OptionalPage.extend({ limit: PageLimit.default(50) });

/**
 * An update's check that it changes a field besides `key`, the one naming its record. A
 * field left out keeps its value; its column holds the default a new record gets.
 */
export const changesSomething = (key?: string) => (input: Record<string, unknown>) =>
  Object.entries(input).some(([name, value]) => name !== key && value !== undefined);

export const NOTHING_TO_CHANGE = 'Change at least one field';

export const pageBy = <T>(rows: T[], limit: number, idOf: (row: T) => string) => {
  const page = rows.slice(0, limit);
  const last = page.at(-1);

  return { items: page, nextCursor: rows.length > limit && last ? idOf(last) : null };
};

export const pageOf = <T extends { id: string }>(rows: T[], limit: number) =>
  pageBy(rows, limit, (row) => row.id);
