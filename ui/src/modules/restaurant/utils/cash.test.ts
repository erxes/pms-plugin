import { describe, expect, it } from 'vite-plus/test';
import { quickAmounts, typedAmount } from '@/restaurant/utils/cash.ts';

describe("the till's amount box", () => {
  it('shows tugrik without empty möngö, and cents only as far as they go', () => {
    expect(typedAmount(1_000_000, 'MNT')).toBe('10000');
    expect(typedAmount(1_000_050, 'MNT')).toBe('10000.5');
    expect(typedAmount(1250, 'USD')).toBe('12.5');
  });
});

describe('the quick amounts beside the keypad', () => {
  it('offers the exact amount, then the next 1 000, 5 000, 10 000 and 20 000', () => {
    expect(quickAmounts(23_500)).toEqual([23_500, 24_000, 25_000, 30_000, 40_000]);
  });

  it('drops a round-up the bill already is', () => {
    expect(quickAmounts(20_000)).toEqual([20_000]);
    expect(quickAmounts(4_200)).toEqual([4_200, 5_000, 10_000, 20_000]);
  });

  it('offers nothing when nothing is due', () => {
    expect(quickAmounts(0)).toEqual([]);
  });
});
