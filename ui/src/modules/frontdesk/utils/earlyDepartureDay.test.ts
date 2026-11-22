import { todayIn } from '@pms/api/dates';
import { earlyDepartureDay } from '@pms/api/stay-dates';
import { describe, expect, it } from 'vite-plus/test';

describe('the date that shortens a stay on check-out', () => {
  it('keeps the first night when a one-night guest leaves on the day they arrive', () => {
    const stay = { checkIn: '2026-11-20', checkOut: '2026-11-21' };

    expect(earlyDepartureDay(stay, stay.checkIn)).toBeNull();
  });

  it('removes later nights from a stay that ends on the day of arrival', () => {
    const stay = { checkIn: '2026-12-31', checkOut: '2027-01-03' };

    expect(earlyDepartureDay(stay, stay.checkIn)).toBe('2027-01-01');
  });

  it('uses the day the guest leaves when they have already stayed more than one night', () => {
    const stay = { checkIn: '2026-11-20', checkOut: '2026-11-25' };

    expect(earlyDepartureDay(stay, '2026-11-23')).toBe('2026-11-23');
    expect(earlyDepartureDay(stay, '2026-11-26')).toBeNull();
  });

  it('uses the property day at the same instant in two time zones', () => {
    const stay = { checkIn: '2026-11-20', checkOut: '2026-11-22' };
    const at = new Date('2026-11-21T17:00:00Z');

    expect(earlyDepartureDay(stay, todayIn('Asia/Ulaanbaatar', at))).toBeNull();
    expect(earlyDepartureDay(stay, todayIn('Pacific/Pago_Pago', at))).toBe('2026-11-21');
  });
});
