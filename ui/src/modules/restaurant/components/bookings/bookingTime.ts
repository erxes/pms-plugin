import { TZDate } from '@date-fns/tz';
import { addDays, dayIn } from '@pms/api/dates';
import type { Outlet } from '@/restaurant/types.ts';

/** The day's hours the timeline shows, from the hour the outlet opens to the hour it closes. */
export interface DayWindow {
  from: Date;
  to: Date;
  /** Whole hours on the axis, first to last, as local hours (24 and up after midnight). */
  hours: number[];
}

const minutesOf = (time: string) => {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);

  return hours * 60 + minutes;
};

/** The moment a day (`YYYY-MM-DD`) and a time (`HH:mm`) name at a time zone. */
export const momentOf = (day: string, time: string, timezone: string) => {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number);
  const [hours = 0, minutes = 0] = time.split(':').map(Number);

  return new Date(new TZDate(year, month - 1, date, hours, minutes, timezone).getTime());
};

/**
 * The outlet's hours on `day`, widened to whole hours: 10:00–22:00 shows 10 to 22, and 18:00–02:00
 * runs past midnight to 26. Round-the-clock hours (the same time) show the whole day.
 */
export const windowOf = (
  outlet: Pick<Outlet, 'opensAt' | 'closesAt'>,
  day: string,
  timezone: string,
): DayWindow => {
  const opens = minutesOf(outlet.opensAt);
  const closes = minutesOf(outlet.closesAt) + (outlet.closesAt <= outlet.opensAt ? 1440 : 0);
  const first = Math.floor(opens / 60);
  const last = Math.ceil(closes / 60);
  const midnight = momentOf(day, '00:00', timezone).getTime();

  return {
    from: new Date(midnight + first * 3_600_000),
    to: new Date(midnight + last * 3_600_000),
    hours: Array.from({ length: last - first }, (_, index) => first + index),
  };
};

/** Where a moment sits along the window, 0 at its start and 1 at its end, kept inside it. */
export const shareOf = (window: DayWindow, at: Date) => {
  const span = window.to.getTime() - window.from.getTime();

  return Math.min(1, Math.max(0, (at.getTime() - window.from.getTime()) / span));
};

/** Where a day opens: the time now while the outlet is open, else the day's first booking. */
export const focusOf = (window: DayWindow, starts: Date[], now: Date) => {
  if (now >= window.from && now < window.to) return now;

  return starts.toSorted((a, b) => a.getTime() - b.getTime())[0] ?? null;
};

/** The window's length in minutes. */
export const minutesIn = (window: DayWindow) =>
  (window.to.getTime() - window.from.getTime()) / 60_000;

const QUARTER_MS = 15 * 60_000;

/**
 * Where a new booking starts by default: the next quarter hour from `now` when a booking of the
 * outlet's length still fits before it closes, else when it next opens. Round-the-clock outlets
 * (the same opening and closing time) take the next quarter hour.
 */
export const firstStart = (
  outlet: Pick<Outlet, 'opensAt' | 'closesAt' | 'bookingMinutes' | 'timezone'>,
  now: Date,
) => {
  const quarter = new Date(Math.ceil((now.getTime() + 60_000) / QUARTER_MS) * QUARTER_MS);

  if (outlet.opensAt === outlet.closesAt) return quarter;

  const open = minutesOf(outlet.closesAt) - minutesOf(outlet.opensAt);
  const openMs = (open > 0 ? open : open + 1440) * 60_000;
  const lengthMs = outlet.bookingMinutes * 60_000;
  const today = dayIn(outlet.timezone, now);

  // Yesterday's hours may still run past midnight; tomorrow's always come.
  for (const offset of [-1, 0, 1]) {
    const opens = momentOf(addDays(today, offset), outlet.opensAt, outlet.timezone).getTime();
    const start = Math.max(quarter.getTime(), opens);

    if (start + lengthMs <= opens + openMs) return new Date(start);
  }

  return quarter;
};

/** A moment snapped to the nearest `step` minutes. */
export const snap = (at: Date, step: number) => {
  const ms = step * 60_000;

  return new Date(Math.round(at.getTime() / ms) * ms);
};

/** A percentage for a CSS variable. */
export const percent = (share: number) => `${(share * 100).toFixed(3)}%`;
