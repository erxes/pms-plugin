import type { Movement } from './types.ts';

export const DRAWER_REFRESH_MS = 10_000;

export const MOVEMENT_LABELS: Record<Movement['kind'], string> = {
  receipt: 'Cash payment',
  refund: 'Cash refund',
  add: 'Cash added',
  remove: 'Cash removed',
  correction: 'Payment correction',
};
