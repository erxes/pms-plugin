import type { Inputs } from '~/lib/api.ts';

export const SERVICE_ORDER_STATUSES = [
  'requested',
  'accepted',
  'done',
  'cancelled',
] as const satisfies NonNullable<Inputs['serviceOrder']['list']['statuses']>;

export const ORDER_CHANNELS = ['guest', 'desk'] as const;
