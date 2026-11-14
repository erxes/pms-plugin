import { nightsBetween } from '../lib/format.ts';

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
  const start = Math.max(nightsBetween(range.from, first), 0);
  const stop = Math.min(end ? nightsBetween(range.from, end) : range.days, range.days);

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
