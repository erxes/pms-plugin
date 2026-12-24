import { describe, expect, it } from 'vite-plus/test';
import { DEFAULT_PREP_MINUTES, lateAfter, waitTone } from '@/restaurant/utils/tickets.ts';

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

describe('the colour of a kitchen ticket’s wait', () => {
  it('stays plain under ten minutes', () => {
    expect(waitTone(0, 15)).toBe('fresh');
    expect(waitTone(9, 15)).toBe('fresh');
  });

  it('turns amber at ten minutes and red at twenty', () => {
    expect(waitTone(10, 15)).toBe('close');
    expect(waitTone(19, 15)).toBe('close');
    expect(waitTone(20, 15)).toBe('late');
  });

  it('waits for a slow dish’s own time before it turns red', () => {
    expect(waitTone(25, 30)).toBe('close');
    expect(waitTone(30, 30)).toBe('late');
  });
});
