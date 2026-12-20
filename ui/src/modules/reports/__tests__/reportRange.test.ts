import { describe, expect, it } from 'vite-plus/test';
import { daysThrough, previousRange, reportRange } from '@/reports/utils/reportRange.ts';

describe('report dates', () => {
  it('reads complete date ranges from the URL, including a single day', () => {
    const period = { from: '2026-10-03', to: '2026-10-07' };
    const oneDay = { from: '2026-10-07', to: '2026-10-07' };

    expect(reportRange(period, '2026-11-22')).toEqual(period);
    expect(reportRange(oneDay, '2026-11-22')).toEqual(oneDay);
  });

  it('reads a range that runs past today, for the nights already booked', () => {
    const ahead = { from: '2026-11-20', to: '2027-01-10' };

    expect(reportRange(ahead, '2026-11-22')).toEqual(ahead);
  });

  it.each([
    { from: null, to: null },
    { from: '2026-10-03', to: '' },
    { from: null, to: '2026-10-07' },
    { from: '2026-10-31', to: '2026-10-07' },
    { from: '2026-02-30', to: '2026-03-01' },
    { from: '2026-10-01', to: '2026-13-01' },
  ])('uses the last 30 days for invalid or unfinished ranges ($from – $to)', (period) => {
    expect(reportRange(period, '2026-01-15')).toEqual({ from: '2025-12-17', to: '2026-01-15' });
  });

  it('counts through the last day and crosses months and leap day', () => {
    expect(daysThrough('2024-03-03', 7)).toEqual({ from: '2024-02-26', to: '2024-03-03' });
    expect(daysThrough('2026-03-01', 90)).toEqual({ from: '2025-12-02', to: '2026-03-01' });
  });

  it('compares a period with as many days just before it', () => {
    expect(previousRange({ from: '2026-12-01', to: '2026-12-19' })).toEqual({
      from: '2026-11-12',
      to: '2026-11-30',
    });
    expect(previousRange({ from: '2026-03-01', to: '2026-03-01' })).toEqual({
      from: '2026-02-28',
      to: '2026-02-28',
    });
  });
});
