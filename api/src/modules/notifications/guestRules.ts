import { CustomerNotificationChannel } from '@erxes/core-contract';
import { z } from 'zod';
import type { EventType } from '#/activity.ts';

interface GuestMessage {
  trigger: EventType;
  on: boolean;
}

const KEYS = [
  'pms.guest.confirmed',
  'pms.guest.changed',
  'pms.guest.cancelled',
  'pms.guest.paid',
] as const;

export type GuestKey = (typeof KEYS)[number];

const MESSAGES: Record<GuestKey, GuestMessage> = {
  'pms.guest.confirmed': {
    trigger: 'pms.reservation.confirmed',
    on: true,
  },
  'pms.guest.changed': {
    trigger: 'pms.reservation.updated',
    on: true,
  },
  'pms.guest.cancelled': {
    trigger: 'pms.reservation.cancelled',
    on: true,
  },
  'pms.guest.paid': {
    trigger: 'pms.folio.payment_received',
    on: true,
  },
};

export const GuestRule = z.object({
  message: z.enum(KEYS),
  on: z.boolean(),
  channels: z
    .array(CustomerNotificationChannel)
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

  return KEYS.map(
    (key) => known.get(key) ?? { message: key, on: MESSAGES[key].on, channels: ['email'] },
  );
};

export const guestMessagesFor = (type: string) =>
  KEYS.filter((key) => MESSAGES[key].trigger === type);
