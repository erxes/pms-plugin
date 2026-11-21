import type { Bar } from '@/calendar/types/grid.ts';
import { describe, expect, it } from 'vite-plus/test';
import {
  columnsOf,
  coveredBy,
  lanesOf,
  monthsOf,
  placeAll,
  spanOf,
} from '@/calendar/utils/lanes.ts';

const bar = (id: string, start: number, span: number): Bar => ({
  id,
  start,
  span,
  label: id,
  title: id,
  tone: 'confirmed',
  to: null,
});

describe('calendar columns and bookings', () => {
  it('clips to the visible nights and leaves checkout free', () => {
    const view = { from: '2026-11-27', days: 4 };

    expect(spanOf(view, '2026-11-24', '2026-11-28')).toEqual({ start: 0, span: 1 });
    expect(spanOf(view, '2026-11-29', null)).toEqual({ start: 2, span: 2 });
    expect(spanOf(view, '2026-11-28', '2026-11-29')).toEqual({ start: 1, span: 1 });
    expect(spanOf(view, '2026-11-30', '2026-12-05')).toEqual({ start: 3, span: 1 });
    expect(spanOf(view, '2026-11-24', '2026-11-27')).toBeNull();
    expect(spanOf(view, '2026-12-01', null)).toBeNull();
  });

  it('stacks overlapping bookings and reuses a lane on its checkout day', () => {
    const bookings = [bar('Later', 4, 2), bar('First', 0, 4), bar('Overlap', 2, 3)];
    const placed = placeAll(bookings);

    expect(placed).toEqual([
      { ...bar('First', 0, 4), lane: 0 },
      { ...bar('Overlap', 2, 3), lane: 1 },
      { ...bar('Later', 4, 2), lane: 0 },
    ]);
    expect(bookings[0]?.id).toBe('Later');
    expect(lanesOf(placed)).toBe(2);
    expect(lanesOf([])).toBe(1);
    expect([...coveredBy([bar('First', 1, 3), bar('Overlap', 2, 2), bar('After', 6, 1)])]).toEqual([
      1, 2, 3, 6,
    ]);
  });

  it('marks both weekend days and gives today precedence on a weekend', () => {
    const days = ['2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30'];

    expect(columnsOf(days, '2026-11-28')).toEqual([
      { day: '2026-11-27', index: 0, kind: 'plain', past: true },
      { day: '2026-11-28', index: 1, kind: 'today', past: false },
      { day: '2026-11-29', index: 2, kind: 'weekend', past: false },
      { day: '2026-11-30', index: 3, kind: 'plain', past: false },
    ]);
    expect(columnsOf(['2026-11-28'], '2026-11-29')[0]).toMatchObject({
      kind: 'weekend',
      past: true,
    });
  });

  it('labels partial months and keeps their header widths within the visible range', () => {
    expect(monthsOf(['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02'])).toEqual([
      { day: '2026-11-29', start: 0, span: 2 },
      { day: '2026-12-01', start: 2, span: 2 },
    ]);
    expect(monthsOf(['2026-12-01', '2026-12-02', '2026-12-03'])).toEqual([
      { day: '2026-12-01', start: 0, span: 3 },
    ]);
    expect(monthsOf([])).toEqual([]);
  });
});
