import { describe, expect, it } from 'vite-plus/test';
import { DEFAULT_PREP_MINUTES, lateAfter } from '@/restaurant/utils/tickets.ts';

describe('when a kitchen ticket shows late', () => {
  it('is fifteen minutes for a ticket with no dishes', () => {
    expect(DEFAULT_PREP_MINUTES).toBe(15);
    expect(lateAfter([])).toBe(15);
  });

  it('is its slowest dish', () => {
    expect(lateAfter([{ prepMinutes: 5 }, { prepMinutes: 25 }, { prepMinutes: 10 }])).toBe(25);
  });

  it('counts a dish without minutes as the default', () => {
    expect(lateAfter([{ prepMinutes: 5 }, { prepMinutes: null }])).toBe(15);
    expect(lateAfter([{ prepMinutes: 30 }, { prepMinutes: null }])).toBe(30);
  });

  it('is a single dish its own minutes, even below the default', () => {
    expect(lateAfter([{ prepMinutes: 4 }])).toBe(4);
    expect(lateAfter([{ prepMinutes: 0 }])).toBe(0);
  });
});
