import type { Inputs } from '~/lib/api.ts';

export const SERVICE_ORDER_STATUSES = [
  'requested',
  'accepted',
  'ready',
  'done',
  'cancelled',
] as const satisfies NonNullable<Inputs['serviceOrder']['list']['statuses']>;

export const ORDER_CHANNELS = ['guest', 'desk'] as const;

/** Pick up orders and kitchen progress from other members' screens. */
export const ORDER_REFRESH_MS = 15_000;
