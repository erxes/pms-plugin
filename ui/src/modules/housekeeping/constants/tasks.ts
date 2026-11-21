import type { Inputs } from '~/lib/api.ts';

export const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const satisfies NonNullable<
  Inputs['housekeeping']['create']['priority']
>[];

export const TASK_TYPES = [
  'checkout',
  'stayover',
  'deep_clean',
  'touch_up',
] as const satisfies NonNullable<Inputs['housekeeping']['create']['type']>[];

export const TASK_STATUSES = [
  'open',
  'in_progress',
  'awaiting_inspection',
  'done',
  'cancelled',
] as const satisfies NonNullable<Inputs['housekeeping']['list']['statuses']>;

export const LOCAL_TIME = "yyyy-MM-dd'T'HH:mm";
