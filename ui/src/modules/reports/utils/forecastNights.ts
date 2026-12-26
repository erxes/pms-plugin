import { addDays } from '@pms/api/dates';
import type { DayRange } from '~/components/DateRows.tsx';
import { FORECAST_DAYS } from '@/reports/states/reportParams.ts';
import { Period } from './reportRange.ts';

/** The nights a forecast is asked for: so many from tomorrow, or two dates. */
export type ForecastNights = { days: (typeof FORECAST_DAYS)[number] } | DayRange;

/** The first and last of so many nights from tomorrow. */
export const nightsAhead = (today: string, days: number): DayRange => ({
  from: addDays(today, 1),
  to: addDays(today, days),
});

/** What the address asks for: its dates while they still lie ahead, else its nights from tomorrow. */
export const forecastNights = (
  params: {
    days: (typeof FORECAST_DAYS)[number];
    forecastFrom: string | null;
    forecastTo: string | null;
  },
  today: string,
): ForecastNights => {
  const dates = Period.safeParse({ from: params.forecastFrom, to: params.forecastTo }).data;

  return dates && dates.from > today ? dates : { days: params.days };
};

/** The address for a picked period. One of the usual periods is kept as its count, so it moves with the days. */
export const forecastParams = (range: DayRange, today: string) => {
  const days = FORECAST_DAYS.find((count) => {
    const nights = nightsAhead(today, count);

    return nights.from === range.from && nights.to === range.to;
  });

  return days
    ? { days, forecastFrom: null, forecastTo: null }
    : { forecastFrom: range.from, forecastTo: range.to };
};
