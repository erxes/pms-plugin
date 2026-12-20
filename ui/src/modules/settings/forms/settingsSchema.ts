import { z } from 'zod';
import { isNumberFormat } from '@pms/api/reservation-number';
import {
  GUEST_DETAILS,
  NO_SHOW,
  OCCUPANCY,
  PAYMENT_METHODS,
} from '@/settings/constants/formOptions.ts';
import type { GuestRule, NoticeRule } from '@/settings/types/settings.ts';

type Translate = (key: string, defaultValue: string) => string;

export const settingsSchema = (t: Translate) => {
  const number = t('number-required', 'Enter a number');

  const prefix = z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{1,10}$/, t('prefix-invalid', 'Use up to 10 capital letters or digits'));

  const time = z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, t('time-required', 'Enter a time like 14:00'));

  const whole = (least: number, most: number) =>
    z
      .int(number)
      .min(least, t('number-too-low', 'Too low'))
      .max(most, t('number-too-high', 'Too high'));

  return z
    .object({
      reservationPrefix: prefix,
      reservationNumberFormat: z
        .string()
        .trim()
        .refine(
          isNumberFormat,
          t('number-format-invalid', 'Use only the listed tokens, with {number} exactly once'),
        ),
      reservationNumberDigits: whole(1, 8),
      folioPrefix: prefix,
      maintenancePrefix: prefix,
      checkPrefix: prefix,
      holdMinutes: whole(1, 60 * 24 * 14),
      checkInTime: time,
      checkOutTime: time,
      taxPercent: z
        .number(number)
        .min(0, t('percent-range', 'Between 0 and 100'))
        .max(100, t('percent-range', 'Between 0 and 100'))
        .multipleOf(0.01, t('percent-decimals', 'At most 2 decimals')),
      taxIncluded: z.boolean(),
      requireInspection: z.boolean(),
      settleAtCheckOut: z.boolean(),
      cashShifts: z.boolean(),
      approvals: z.boolean(),
      // Left empty while approvals are off, it saves as 0; the refine below needs it when on.
      approvalLimit: z.number().min(0, t('number-too-low', 'Too low')).or(z.nan()),
      noShowCharge: z.enum(NO_SHOW),
      dayClosesAt: time.refine(
        (value) => value <= '12:00',
        t('day-close-noon', 'Close the day by noon'),
      ),
      autoNoShow: z.boolean(),
      occupancyBase: z.enum(OCCUPANCY),
      cancellationPolicy: z
        .array(z.object({ withinDays: whole(0, 3650), penaltyPercent: whole(0, 100) }))
        .max(20, t('policy-too-long', 'Use at most 20 tiers'))
        .refine(
          (tiers) => new Set(tiers.map((tier) => tier.withinDays)).size === tiers.length,
          t('policy-same-days', 'Two tiers have the same number of days'),
        ),
      paymentMethods: z
        .array(z.enum(PAYMENT_METHODS))
        .min(1, t('payment-methods-required', 'Keep at least one payment method on')),
      requiredGuestDetails: z.array(z.enum(GUEST_DETAILS)),
      cashCurrencies: z.array(z.string()),
      notifications: z.array(
        z.custom<NoticeRule>((value) => typeof value === 'object' && value !== null),
      ),
      guestMessages: z.array(
        z.custom<GuestRule>((value) => typeof value === 'object' && value !== null),
      ),
    })
    .refine((values) => !values.approvals || values.approvalLimit > 0, {
      message: t('approval-limit-required', 'Enter an amount above 0, or turn approvals off'),
      path: ['approvalLimit'],
    });
};
