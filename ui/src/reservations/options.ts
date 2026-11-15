import type { Inputs } from '../lib/api.ts';
import { text } from '../lib/form.ts';

type Channel = NonNullable<Inputs['reservation']['create']['channel']>;

export type ReservationStatus = NonNullable<Inputs['reservation']['list']['statuses']>[number];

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

export const ANY_ROOM = 'any';

export const roomOf = (form: FormData) => {
  const value = text(form, 'roomId');

  return value && value !== ANY_ROOM ? value : null;
};
