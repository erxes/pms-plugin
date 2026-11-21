import type { Settings } from '~/lib/api.ts';

export const NO_SHOW = [
  'none',
  'first_night',
  'full',
] as const satisfies Settings['noShowCharge'][];

export const OCCUPANCY = ['sellable', 'all'] as const satisfies Settings['occupancyBase'][];

export const PAYMENT_METHODS = [
  'cash',
  'card',
  'bank_transfer',
  'invoice',
  'other',
] as const satisfies Settings['paymentMethods'];

export const GUEST_DETAILS = [
  'phone',
  'email',
  'nationality',
  'document',
] as const satisfies Settings['requiredGuestDetails'];
