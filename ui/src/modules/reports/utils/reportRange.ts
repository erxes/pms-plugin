import { addDays, daysBetween } from '@pms/api/dates';
import { z } from 'zod';
import type { DayRange } from '~/components/DateRows.tsx';

export const Period = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .refine(({ from, to }) => from <= to);

/** A preset counts both the first day and the last day. */
export const daysThrough = (to: string, days: number): DayRange => ({
  from: addDays(to, 1 - days),
  to,
});

export const reportRange = (params: { from: string | null; to: string | null }, today: string) =>
  Period.safeParse(params).data ?? daysThrough(today, 30);

/** The same number of days just before a period, to compare the period with. */
export const previousRange = ({ from, to }: DayRange): DayRange => {
  const days = daysBetween(from, to) + 1;

  return { from: addDays(from, -days), to: addDays(from, -1) };
};
