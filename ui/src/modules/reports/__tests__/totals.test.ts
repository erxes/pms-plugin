import { describe, expect, it } from 'vite-plus/test';
import { perNight, shareOf, sumOf } from '@/reports/utils/totals.ts';

describe('report totals', () => {
  it('adds up a figure of each row', () => {
    expect(sumOf([{ amount: 2 }, { amount: 3 }], (row) => row.amount)).toBe(5);
    expect(sumOf([], (row: { amount: number }) => row.amount)).toBe(0);
  });

  it('gives a share in percent to one decimal, and none of nothing', () => {
    expect(shareOf(1, 3)).toBe(33.3);
    expect(shareOf(5, 5)).toBe(100);
    expect(shareOf(0, 0)).toBeNull();
  });

  it('divides by nights to the minor unit, and 0 when none were sold', () => {
    expect(perNight(300_001, 2)).toBe(150_001);
    expect(perNight(500, 0)).toBe(0);
  });
});
