import type { Inputs } from '~/lib/api.ts';

export const CATEGORIES = [
  'plumbing',
  'electrical',
  'hvac',
  'furniture',
  'appliance',
  'other',
] as const satisfies NonNullable<Inputs['maintenance']['create']['category']>[];
