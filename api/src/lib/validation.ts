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

/** Days of the week, 0 = Sunday, each once and sorted. */
export const Weekdays = z
  .array(z.int().min(0).max(6))
  .min(1)
  .max(7)
  .transform((days) => [...new Set(days)].toSorted((a, b) => a - b));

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

/**
 * An update's check that it changes a field besides `keys`, the ones naming its record. A
 * field left out keeps its value; its column holds the default a new record gets.
 */
export const changesSomething =
  (...keys: string[]) =>
  (input: Record<string, unknown>) =>
    Object.entries(input).some(([name, value]) => !keys.includes(name) && value !== undefined);

export const NOTHING_TO_CHANGE = 'Change at least one field';
