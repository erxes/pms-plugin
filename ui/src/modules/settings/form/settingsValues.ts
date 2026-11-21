import { z } from 'zod';
import type { Inputs, Settings } from '~/lib/api.ts';

const NO_SHOW = ['none', 'first_night', 'full'] as const satisfies Settings['noShowCharge'][];

const OCCUPANCY = ['sellable', 'all'] as const satisfies Settings['occupancyBase'][];

const PAYMENT_METHODS = [
  'cash',
  'card',
  'bank_transfer',
  'invoice',
  'other',
] as const satisfies Settings['paymentMethods'];

const GUEST_DETAILS = [
  'phone',
  'email',
  'nationality',
  'document',
] as const satisfies Settings['requiredGuestDetails'];

export type PaymentMethod = Settings['paymentMethods'][number];

export type GuestDetail = Settings['requiredGuestDetails'][number];

export type NoticeRule = Settings['notifications'][number];

export type NoticeKey = NoticeRule['notice'];

export type GuestRule = Settings['guestMessages'][number];

export type GuestKey = GuestRule['message'];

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

  return z.object({
    reservationPrefix: prefix,
    folioPrefix: prefix,
    maintenancePrefix: prefix,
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
    noShowCharge: z.enum(NO_SHOW),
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
    notifications: z.array(
      z.custom<NoticeRule>((value) => typeof value === 'object' && value !== null),
    ),
    guestMessages: z.array(
      z.custom<GuestRule>((value) => typeof value === 'object' && value !== null),
    ),
  });
};

export type SettingsValues = z.infer<ReturnType<typeof settingsSchema>>;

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
  requiredGuestDetails: settings.requiredGuestDetails,
  notifications: settings.notifications,
  guestMessages: settings.guestMessages,
});

export const inputOf = (values: SettingsValues): Inputs['settings']['update'] => values;
