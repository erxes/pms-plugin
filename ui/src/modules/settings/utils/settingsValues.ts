import type { Inputs, Settings } from '~/lib/api.ts';
import type { SettingsValues } from '@/settings/types/settings.ts';

export const valuesOf = (settings: Settings): SettingsValues => ({
  reservationPrefix: settings.reservationPrefix,
  reservationNumberFormat: settings.reservationNumberFormat,
  reservationNumberDigits: settings.reservationNumberDigits,
  folioPrefix: settings.folioPrefix,
  maintenancePrefix: settings.maintenancePrefix,
  checkPrefix: settings.checkPrefix,
  holdMinutes: settings.holdMinutes,
  checkInTime: settings.checkInTime,
  checkOutTime: settings.checkOutTime,
  taxPercent: settings.taxPercent,
  taxIncluded: settings.taxIncluded,
  requireInspection: settings.requireInspection,
  settleAtCheckOut: settings.settleAtCheckOut,
  noShowCharge: settings.noShowCharge,
  dayClosesAt: settings.dayClosesAt,
  autoNoShow: settings.autoNoShow,
  occupancyBase: settings.occupancyBase,
  cancellationPolicy: settings.cancellationPolicy,
  paymentMethods: settings.paymentMethods,
  requiredGuestDetails: settings.requiredGuestDetails,
  notifications: settings.notifications,
  guestMessages: settings.guestMessages,
});

export const inputOf = (
  propertyId: string,
  values: SettingsValues,
): Inputs['settings']['update'] => ({ propertyId, ...values });
