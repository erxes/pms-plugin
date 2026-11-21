import type { Inputs } from '~/lib/api.ts';

export const ORDER_STATUSES = [
  'open',
  'in_progress',
  'completed',
  'closed',
  'cancelled',
] as const satisfies NonNullable<Inputs['maintenance']['list']['statuses']>;
