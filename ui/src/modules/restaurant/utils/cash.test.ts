import { describe, expect, it } from 'vite-plus/test';
import { cashSuggestions, typedAmount } from '@/restaurant/utils/cash.ts';

describe('cash a guest is likely to hand over', () => {
  it('rounds the bill up to the notes a till offers, up to a hundred thousand', () => {
    expect(cashSuggestions(10_000)).toEqual([20_000, 50_000, 100_000]);
    expect(cashSuggestions(21_780)).toEqual([22_000, 25_000, 30_000, 40_000, 50_000, 100_000]);
  });

  it('offers nothing when nothing is due', () => {
    expect(cashSuggestions(0)).toEqual([]);
  });
});

describe("the till's amount box", () => {
  it('shows tugrik without empty möngö, and cents only as far as they go', () => {
    expect(typedAmount(1_000_000, 'MNT')).toBe('10000');
    expect(typedAmount(1_000_050, 'MNT')).toBe('10000.5');
    expect(typedAmount(1250, 'USD')).toBe('12.5');
  });
});
