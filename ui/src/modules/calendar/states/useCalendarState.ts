import { addDays, daysBetween } from '@pms/api/dates';
import { useState } from 'react';
import type { DayRange } from '~/components/DateRows.tsx';
import { hotelDay } from '~/lib/format.ts';

export const useCalendarState = (timezone: string) => {
  const today = hotelDay(timezone);
  const [{ from, days }, setPeriod] = useState({ from: today, days: 14 });
  const [type, setType] = useState('all');
  const to = addDays(from, days);

  return {
    today,
    from,
    to,
    days,
    type,
    setType,
    setFrom: (next: string) => setPeriod({ from: next, days }),
    setDays: (next: number) => setPeriod({ from, days: next }),
    setRange: (range: DayRange) =>
      setPeriod({ from: range.from, days: daysBetween(range.from, range.to) + 1 }),
  };
};
