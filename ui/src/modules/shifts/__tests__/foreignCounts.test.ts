import { describe, expect, it } from 'vite-plus/test';
import { anyDiffers, currenciesToCount, expectedIn } from '@/shifts/utils/foreignCounts.ts';

const held = [{ currency: 'EUR', amount: 5_000 }];

describe('foreign cash counts', () => {
  it('counts each currency the property takes and each the drawer holds', () => {
    expect(currenciesToCount(['USD'], held)).toEqual(['EUR', 'USD']);
    expect(currenciesToCount(['EUR'], held)).toEqual(['EUR']);
  });

  it('expects nothing of a currency the drawer does not hold', () => {
    expect(expectedIn(held, 'EUR')).toBe(5_000);
    expect(expectedIn(held, 'USD')).toBe(0);
  });

  it('differs once a typed count is not what the drawer should hold', () => {
    expect(anyDiffers(held, { EUR: 5_000, USD: 0 })).toBe(false);
    expect(anyDiffers(held, { EUR: 4_000 })).toBe(true);
    expect(anyDiffers(held, { USD: 100 })).toBe(true);
    expect(anyDiffers(held, {})).toBe(false);
  });
});
