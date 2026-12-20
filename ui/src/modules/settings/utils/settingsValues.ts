import { fromAmountInput, toAmountInput } from 'erxes-ui';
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
  cashShifts: settings.cashShifts,
  approvals: settings.approvalLimit > 0,
  approvalLimit: Number(toAmountInput(settings.approvalLimit, settings.propertyCurrency)),
  noShowCharge: settings.noShowCharge,
  dayClosesAt: settings.dayClosesAt,
  autoNoShow: settings.autoNoShow,
  occupancyBase: settings.occupancyBase,
  cancellationPolicy: settings.cancellationPolicy,
  paymentMethods: settings.paymentMethods,
  cashCurrencies: settings.cashCurrencies,
  requiredGuestDetails: settings.requiredGuestDetails,
  notifications: settings.notifications,
  guestMessages: settings.guestMessages,
});

/**
 * What `settings.update` saves: the form's values, for the one property they belong to. The
 * approval limit is typed in the property's currency and sent in its minor units; with approvals
 * off it is 0, which asks for none.
 */
export const inputOf = (
  { approvals, ...values }: SettingsValues,
  { propertyId, propertyCurrency }: Pick<Settings, 'propertyId' | 'propertyCurrency'>,
): Inputs['settings']['update'] => ({
  ...values,
  approvalLimit: approvals ? fromAmountInput(String(values.approvalLimit), propertyCurrency) : 0,
  propertyId,
});
