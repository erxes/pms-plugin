import type { Room } from '~/lib/api.ts';

export const ROOM_STATES = [
  'vacant_clean',
  'vacant_dirty',
  'inspected',
  'occupied',
  'out_of_order',
  'out_of_service',
] as const satisfies Room['state'][];

export const EDITABLE_ROOM_STATUSES = ['vacant_clean', 'vacant_dirty', 'inspected'] as const;

export const ROOM_BLOCK_KINDS = ['out_of_order', 'out_of_service'] as const;
