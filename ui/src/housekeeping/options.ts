import type { Inputs } from '../lib/api.ts';
import { text } from '../lib/form.ts';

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

export const whenOf = (form: FormData, name: string) => {
  const value = text(form, name);

  return value ? new Date(value) : null;
};

export const LOCAL_TIME = "yyyy-MM-dd'T'HH:mm";
