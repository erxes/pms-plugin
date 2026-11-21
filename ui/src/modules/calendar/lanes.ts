import { daysBetween } from '@pms/api/dates';

export interface Bar {
  id: string;
  label: string;
  title: string;
  tone: string;
  to: string | null;
  start: number;
  span: number;
}

export interface Placed extends Bar {
  lane: number;
}

export const spanOf = (
  range: { from: string; days: number },
  first: string,
  end: string | null,
) => {
  const start = Math.max(daysBetween(range.from, first), 0);
  const stop = Math.min(end ? daysBetween(range.from, end) : range.days, range.days);

  return stop > start ? { start, span: stop - start } : null;
};

export const placeAll = (bars: Bar[]): Placed[] => {
  const ends: number[] = [];

  return bars
    .toSorted((a, b) => a.start - b.start)
    .map((bar) => {
      const free = ends.findIndex((end) => end <= bar.start);
      const lane = free === -1 ? ends.length : free;

      ends[lane] = bar.start + bar.span;

      return { ...bar, lane };
    });
};

export const lanesOf = (placed: Placed[]) =>
  placed.reduce((most, bar) => Math.max(most, bar.lane + 1), 1);

export type DayKind = 'today' | 'weekend' | 'plain';

/** A night's column: its day, its place in the range and how its cells are shaded. */
export interface DayColumn {
  day: string;
  index: number;
  kind: DayKind;
  past: boolean;
}

const isWeekend = (day: string) => [0, 6].includes(new Date(`${day}T00:00:00`).getDay());

export const columnsOf = (days: string[], today: string): DayColumn[] =>
  days.map((day, index) => ({
    day,
    index,
    kind: day === today ? 'today' : isWeekend(day) ? 'weekend' : 'plain',
    past: day < today,
  }));

/** The nights a row's bars cover, by their place in the range. */
export const coveredBy = (bars: Bar[]) =>
  new Set(bars.flatMap((bar) => Array.from({ length: bar.span }, (_, night) => bar.start + night)));

/** Where each month starts in the range and how many of its nights show. */
export const monthsOf = (days: string[]) => {
  const starts = days.flatMap((day, index) => (index === 0 || day.endsWith('-01') ? [index] : []));

  return starts.map((start, at) => ({
    day: days[start] ?? '',
    start,
    span: (starts[at + 1] ?? days.length) - start,
  }));
};
