import type { Inputs } from '~/lib/api.ts';

type Messages = Inputs['channel']['messages'];

export const ENVIRONMENTS = [
  'sandbox',
  'live',
] as const satisfies Inputs['channel']['saveKey']['environment'][];

export const MESSAGE_KINDS = [
  'setup',
  'products',
  'availability',
  'restrictions',
  'bookings',
  'ack',
  'webhook',
  'channels',
] as const satisfies NonNullable<Messages['kind']>[];

export const CONNECT_MODES = [
  'create',
  'link',
] as const satisfies Inputs['channel']['connect']['mode'][];
