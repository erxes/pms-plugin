import { describe, expect, it } from 'vite-plus/test';
import { focusOf, windowOf } from '@/restaurant/components/bookings/bookingTime.ts';

const TZ = 'Asia/Ulaanbaatar';

/** Ulaanbaatar is UTC+8 all year. */
const at = (local: string) => new Date(`${local}:00+08:00`);

const day = windowOf({ opensAt: '10:00', closesAt: '23:00' }, '2026-12-20', TZ);

describe('where the table booking timeline opens', () => {
  it('is the time now while the outlet is open', () => {
    expect(focusOf(day, [at('2026-12-20T20:00')], at('2026-12-20T13:30'))).toEqual(
      at('2026-12-20T13:30'),
    );
  });

  it('is the first booking on a day the outlet is not open now', () => {
    expect(
      focusOf(day, [at('2026-12-20T21:00'), at('2026-12-20T20:00')], at('2026-12-19T23:30')),
    ).toEqual(at('2026-12-20T20:00'));
  });

  it('is nothing, the opening hour, on a day with no bookings', () => {
    expect(focusOf(day, [], at('2026-12-21T09:00'))).toBeNull();
  });
});
