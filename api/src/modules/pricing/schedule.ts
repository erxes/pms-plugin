import { addDays, type partsIn, weekdayOf } from '#/lib/dates.ts';
import type { PricingSettings } from './settings.ts';

type Clock = ReturnType<typeof partsIn>;

type Window = PricingSettings['windows'][number];

const allowedDay = (rule: PricingSettings, day: string) =>
  (!rule.startDate || rule.startDate <= day) &&
  (!rule.endDate || day <= rule.endDate) &&
  !rule.closedDates.includes(day);

/** An overnight window runs until its exclusive end, even when the new day is closed. */
const startsOn = (window: Window, { day, time }: Clock) => {
  if (window.start === null || window.end === null) return day;

  if (window.start < window.end) return time >= window.start && time < window.end ? day : null;

  if (time >= window.start) return day;

  return time < window.end ? addDays(day, -1) : null;
};

const matchesAt = (rule: PricingSettings, clock: Clock) => {
  if (!rule.windows.length) return allowedDay(rule, clock.day);

  return rule.windows.some((window) => {
    const day = startsOn(window, clock);

    return (
      day !== null &&
      allowedDay(rule, day) &&
      (!window.weekdays.length || window.weekdays.includes(weekdayOf(day))) &&
      (!window.monthDays.length || window.monthDays.includes(Number(day.slice(8, 10)))) &&
      (!window.months.length || window.months.includes(Number(day.slice(5, 7))))
    );
  });
};

export const matchesSchedule = (
  rule: PricingSettings,
  moments: { createdAt: Date; checkoutAt: Date },
  clock: (at: Date) => Clock,
) => {
  if (!rule.startDate && !rule.endDate && !rule.windows.length && !rule.closedDates.length) {
    return true;
  }

  if (rule.moment === 'orderCreated') return matchesAt(rule, clock(moments.createdAt));

  return (
    matchesAt(rule, clock(moments.checkoutAt)) ||
    (rule.moment === 'either' && matchesAt(rule, clock(moments.createdAt)))
  );
};
