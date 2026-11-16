import type { Inputs } from '../lib/api.ts';
import { text } from '../lib/form.ts';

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

export const channelOf = (form: FormData) =>
  CHANNELS.find((channel) => channel === text(form, 'channel')) ?? 'direct';
