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
  approvalLimit: 5_000_000,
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
    const input = inputOf(valuesOf(saruulHouse), { ...saruulHouse, propertyId: 'B' });

    expect(input.propertyId).toBe('B');
    expect(input.holdMinutes).toBe(20);
  });

  it('the approval limit is typed in tugrik and saved in minor units', () => {
    expect(valuesOf(saruulHouse).approvals).toBe(true);
    expect(valuesOf(saruulHouse).approvalLimit).toBe(50_000);
    expect(inputOf(valuesOf(saruulHouse), saruulHouse).approvalLimit).toBe(5_000_000);
  });

  it('approvals turned off save a limit of 0, which asks for none', () => {
    const values = { ...valuesOf(saruulHouse), approvals: false };

    expect(inputOf(values, saruulHouse).approvalLimit).toBe(0);
    expect(valuesOf({ ...saruulHouse, approvalLimit: 0 }).approvals).toBe(false);
  });
});
