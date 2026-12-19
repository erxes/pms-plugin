import { int, optionalInt, text } from '~/lib/form.ts';
import { policyOf } from './cancellationPolicy.ts';
import { MEAL_PLANS, NO_SHOW_CHARGES } from '@/rates/constants/rateOptions.ts';
import { chosenId } from '@/rates/utils/formChoices.ts';

export const fieldsOf = (form: FormData) => ({
  code: text(form, 'code'),
  name: text(form, 'name'),
  description: form.has('description') ? text(form, 'description') : undefined,
  mealPlan: MEAL_PLANS.find((meal) => meal === text(form, 'mealPlan')) ?? 'room_only',
  minStay: int(form, 'minStay') || 1,
  maxStay: optionalInt(form, 'maxStay'),
  depositPercent: int(form, 'depositPercent'),
  noShowCharge: NO_SHOW_CHARGES.find((charge) => charge === text(form, 'noShowCharge')) ?? null,
  parentId: chosenId(form, 'parentId'),
  adjustPercent: Number(text(form, 'adjustPercent') || 0),
  cancellationPolicy: policyOf(form),
});
