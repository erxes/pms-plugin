import { describe, expect, it } from 'vite-plus/test';
import { otaName } from '@/channels/utils/otaNames.ts';

describe('otaName', () => {
  it('names an OTA by its channel code and by its booking code', () => {
    expect(otaName('CTrip')).toBe('Trip.com');
    expect(otaName('CTP')).toBe('Trip.com');
    expect(otaName('BDC', 'BookingCom')).toBe('Booking.com');
  });

  it('falls back to the name sent, then to the code', () => {
    expect(otaName('XYZ', 'Small OTA')).toBe('Small OTA');
    expect(otaName('XYZ')).toBe('XYZ');
  });
});
