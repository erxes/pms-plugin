import type { Inputs } from '~/lib/api.ts';

type Channel = NonNullable<Inputs['reservation']['create']['channel']>;

type ReservationStatus = NonNullable<Inputs['reservation']['list']['statuses']>[number];

export const CHANNELS = [
  'direct',
  'walk_in',
  'phone',
  'website',
  'ota',
  'agent',
  'api',
] as const satisfies Channel[];

export const STATUSES = [
  'pending',
  'confirmed',
  'checked_in',
  'checked_out',
  'cancelled',
  'no_show',
] as const satisfies ReservationStatus[];

export const MODES = ['hold', 'confirm'] as const;
