const DAY_MS = 86_400_000;

const utc = (day: string) => new Date(`${day}T00:00:00Z`);

export const addDays = (day: string, days: number) =>
  new Date(utc(day).getTime() + days * DAY_MS).toISOString().slice(0, 10);

/** The longest stay, hold or search. */
export const MAX_NIGHTS = 365;

export const daysBetween = (from: string, to: string) =>
  Math.round((utc(to).getTime() - utc(from).getTime()) / DAY_MS);

export const nightsOf = (checkIn: string, checkOut: string) =>
  Array.from({ length: Math.max(daysBetween(checkIn, checkOut), 0) }, (_, index) =>
    addDays(checkIn, index),
  );

export const weekdayOf = (day: string) => utc(day).getUTCDay();

export const isTimezone = (timezone: string) => {
  try {
    return (
      new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).resolvedOptions().timeZone !== ''
    );
  } catch {
    return false;
  }
};

export const partsIn = (timezone: string, at: Date) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);

  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((candidate) => candidate.type === type)?.value ?? '';

  return {
    day: `${part('year')}-${part('month')}-${part('day')}`,
    time: `${part('hour')}:${part('minute')}`,
  };
};

export const todayIn = (timezone: string, at = new Date()) => partsIn(timezone, at).day;

export const timeIn = (timezone: string, at = new Date()) => partsIn(timezone, at).time;

export const dayIn = (timezone: string, at: Date) => partsIn(timezone, at).day;
