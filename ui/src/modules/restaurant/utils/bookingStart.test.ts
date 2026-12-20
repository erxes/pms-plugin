import { describe, expect, it } from 'vite-plus/test';
import { firstStart } from '@/restaurant/components/bookings/bookingTime.ts';

const TZ = 'Asia/Ulaanbaatar';

/** Ulaanbaatar is UTC+8 all year. */
const at = (local: string) => new Date(`${local}:00+08:00`);

const outlet = (opensAt: string, closesAt: string, bookingMinutes = 90) => ({
  opensAt,
  closesAt,
  bookingMinutes,
  timezone: TZ,
});

describe('where a new table booking starts', () => {
  it('is the next quarter hour while a booking still fits before closing', () => {
    expect(firstStart(outlet('10:00', '22:00'), at('2026-12-20T13:07'))).toEqual(
      at('2026-12-20T13:15'),
    );
  });

  it('is the opening time before the outlet opens', () => {
    expect(firstStart(outlet('10:00', '22:00'), at('2026-12-20T07:40'))).toEqual(
      at('2026-12-20T10:00'),
    );
  });

  it('is the next day’s opening once a booking no longer fits', () => {
    expect(firstStart(outlet('10:00', '22:00'), at('2026-12-20T21:00'))).toEqual(
      at('2026-12-21T10:00'),
    );
    expect(firstStart(outlet('10:00', '22:00'), at('2026-12-20T23:10'))).toEqual(
      at('2026-12-21T10:00'),
    );
  });

  it('keeps last night’s hours that run past midnight', () => {
    expect(firstStart(outlet('18:00', '02:00', 60), at('2026-12-21T00:20'))).toEqual(
      at('2026-12-21T00:30'),
    );
    expect(firstStart(outlet('18:00', '02:00', 60), at('2026-12-21T01:30'))).toEqual(
      at('2026-12-21T18:00'),
    );
  });

  it('is the next quarter hour at an outlet open round the clock', () => {
    expect(firstStart(outlet('00:00', '00:00'), at('2026-12-20T03:59'))).toEqual(
      at('2026-12-20T04:00'),
    );
  });
});
