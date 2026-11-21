import { CustomerNotificationChannel } from '@erxes/core-contract';
import { z } from 'zod';
import type { EventType } from '#/manifest/activity.ts';

const KEYS = [
  'pms.guest.confirmed',
  'pms.guest.changed',
  'pms.guest.cancelled',
  'pms.guest.paid',
  'pms.guest.arriving',
] as const;

export type GuestKey = (typeof KEYS)[number];

const TRIGGERS: Record<GuestKey, EventType | null> = {
  'pms.guest.confirmed': 'pms.reservation.confirmed',
  'pms.guest.changed': 'pms.reservation.updated',
  'pms.guest.cancelled': 'pms.reservation.cancelled',
  'pms.guest.paid': 'pms.folio.payment_received',
  'pms.guest.arriving': null,
};

export const GuestRule = z.object({
  message: z.enum(KEYS),
  on: z.boolean(),
  channels: z
    .array(CustomerNotificationChannel)
    .min(1)
    .max(2)
    .refine((channels) => new Set(channels).size === channels.length, 'each once'),
});

export type GuestRule = z.infer<typeof GuestRule>;

export const GuestRules = z
  .array(GuestRule)
  .max(KEYS.length)
  .refine((rules) => new Set(rules.map((rule) => rule.message)).size === rules.length, 'each once');

export const guestRulesOf = (saved: unknown): GuestRule[] => {
  const rows = z.array(z.unknown()).safeParse(saved);

  const known = new Map(
    (rows.success ? rows.data : []).flatMap((row) => {
      const rule = GuestRule.safeParse(row);

      return rule.success ? [[rule.data.message, rule.data] as const] : [];
    }),
  );

  return KEYS.map((key) => known.get(key) ?? { message: key, on: false, channels: ['email'] });
};

export const guestMessagesFor = (type: string) => KEYS.filter((key) => TRIGGERS[key] === type);
