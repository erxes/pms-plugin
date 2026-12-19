import type { Plan } from '@/rates/types/plan.ts';
import type { Restriction } from '@/rates/types/restriction.ts';

export const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const;

export const MEAL_PLANS = [
  'room_only',
  'breakfast',
  'half_board',
  'full_board',
  'all_inclusive',
] as const satisfies Plan['mealPlan'][];

export const RATE_PLAN_STATUSES = [
  'draft',
  'active',
  'inactive',
] as const satisfies Plan['status'][];

export const NONE = 'none';

/** The no-show choice that leaves the charge to the property's setting. */
export const PROPERTY_RULE = 'property';

export const NO_SHOW_CHARGES = ['none', 'first_night', 'full'] as const satisfies NonNullable<
  Plan['noShowCharge']
>[];

/** Everywhere binds the front desk, the website and channels; channels binds only channels. */
export const RESTRICTION_SCOPES = [
  'everywhere',
  'channels',
] as const satisfies Restriction['appliesTo'][];
