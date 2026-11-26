import { describe, expect, it } from 'vite-plus/test';
import { wholeIn } from '@/restaurant/utils/numbers.ts';

describe('a typed whole number held to its bounds', () => {
  it('keeps a number inside them', () => {
    expect(wholeIn('60', 15, 720)).toBe(60);
    expect(wholeIn('15', 15, 720)).toBe(15);
    expect(wholeIn('720', 15, 720)).toBe(720);
  });

  it('raises one below the least to it', () => {
    expect(wholeIn('6', 15, 720)).toBe(15);
    expect(wholeIn('-3', 1, 500)).toBe(1);
  });

  it('lowers one above the most to it', () => {
    expect(wholeIn('9000', 15, 720)).toBe(720);
    expect(wholeIn('501', 1, 500)).toBe(500);
  });

  it('is the least for what is not a number', () => {
    expect(wholeIn('', 1, 500)).toBe(1);
    expect(wholeIn('abc', 15, 720)).toBe(15);
  });

  it('drops a fraction', () => {
    expect(wholeIn('2.9', 1, 500)).toBe(2);
  });
});
