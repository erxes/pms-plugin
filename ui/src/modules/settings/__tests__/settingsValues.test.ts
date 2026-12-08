import { describe, expect, it } from 'vite-plus/test';
import type { Settings } from '~/lib/api.ts';
import { inputOf, valuesOf } from '@/settings/utils/settingsValues.ts';

const saruulHouse: Settings = {
  propertyId: 'A',
  propertyCurrency: 'MNT',
  cashCurrencies: [],
  propertyName: 'Saruul House',
  reservationPrefix: 'RS',
  reservationNumberFormat: '{prefix}-{year}{month}{day}-{number}',
  reservationNumberDigits: 4,
  folioPrefix: 'FO',
  maintenancePrefix: 'MO',
  checkPrefix: 'CH',
  holdMinutes: 20,
  checkInTime: '14:00',
  checkOutTime: '12:00',
  taxPercent: 10,
  taxIncluded: true,
  requireInspection: false,
  settleAtCheckOut: true,
  noShowCharge: 'first_night',
  dayClosesAt: '04:00',
  autoNoShow: false,
  cashShifts: false,
  occupancyBase: 'sellable',
  cancellationPolicy: [],
  paymentMethods: ['cash'],
  requiredGuestDetails: [],
  notifications: [],
  guestMessages: [],
};

describe('settings values', () => {
  it("valuesOf shows Saruul House's own hold", () => {
    expect(valuesOf(saruulHouse).holdMinutes).toBe(20);
  });

  it('inputOf sends the property id', () => {
    const input = inputOf(valuesOf(saruulHouse), 'B');

    expect(input.propertyId).toBe('B');
    expect(input.holdMinutes).toBe(20);
  });
});
