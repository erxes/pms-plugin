import type { GuestKey, GuestRule } from '@/settings/types/settings.ts';

export const META: Record<GuestKey, { label: string; hint: string }> = {
  'pms.guest.confirmed': { label: 'Booking confirmed', hint: 'The dates, room and total.' },
  'pms.guest.changed': {
    label: 'Booking changed',
    hint: 'New dates, room type, guests or price on a confirmed booking.',
  },
  'pms.guest.cancelled': { label: 'Booking cancelled', hint: 'With the refund due, if any.' },
  'pms.guest.paid': { label: 'Payment receipt', hint: 'Each payment the hotel receives.' },
  'pms.guest.arriving': {
    label: 'Arriving tomorrow',
    hint: 'At 10:00 hotel time the day before, with the check-in time.',
  },
};

export const CHANNELS = [
  { channel: 'email', label: 'Email' },
  { channel: 'sms', label: 'SMS' },
] as const satisfies { channel: GuestRule['channels'][number]; label: string }[];
