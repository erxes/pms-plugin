import type { Inputs, Settings } from '~/lib/api.ts';
import type { SettingsValues } from '@/settings/types/settings.ts';

export const valuesOf = (settings: Settings): SettingsValues => ({
  reservationPrefix: settings.reservationPrefix,
  folioPrefix: settings.folioPrefix,
  maintenancePrefix: settings.maintenancePrefix,
  holdMinutes: settings.holdMinutes,
  checkInTime: settings.checkInTime,
  checkOutTime: settings.checkOutTime,
  taxPercent: settings.taxPercent,
  taxIncluded: settings.taxIncluded,
  requireInspection: settings.requireInspection,
  settleAtCheckOut: settings.settleAtCheckOut,
  noShowCharge: settings.noShowCharge,
  occupancyBase: settings.occupancyBase,
  cancellationPolicy: settings.cancellationPolicy,
  paymentMethods: settings.paymentMethods,
  paymentGatewayIds: settings.paymentGatewayIds,
  requiredGuestDetails: settings.requiredGuestDetails,
  notifications: settings.notifications,
  guestMessages: settings.guestMessages,
});

export const inputOf = (values: SettingsValues): Inputs['settings']['update'] => values;
