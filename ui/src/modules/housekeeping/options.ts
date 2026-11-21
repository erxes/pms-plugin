import { requestedStart } from '@/services/orders/serviceOrder.ts';
import type { Inputs } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';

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

export const CATEGORIES = [
  'plumbing',
  'electrical',
  'hvac',
  'furniture',
  'appliance',
  'other',
] as const satisfies NonNullable<Inputs['maintenance']['create']['category']>[];

export const pick = <T extends string>(options: readonly T[], value: string, fallback: T) =>
  options.find((option) => option === value) ?? fallback;

/** A typed day and time, read as the clock of the property in `timezone`. */
export const whenOf = (form: FormData, name: string, timezone: string | undefined) => {
  const value = text(form, name);

  if (!value) return null;

  return timezone ? requestedStart(value, timezone) : new Date(value);
};

export const LOCAL_TIME = "yyyy-MM-dd'T'HH:mm";
