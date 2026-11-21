import { int, optionalInt, text } from '~/lib/form.ts';
import { policyOf } from './cancellationPolicy.ts';
import { MEAL_PLANS, NONE } from '@/rates/constants/rateOptions.ts';

export const fieldsOf = (form: FormData) => {
  const parent = text(form, 'parentId');

  return {
    code: text(form, 'code'),
    name: text(form, 'name'),
    description: form.has('description') ? text(form, 'description') : undefined,
    mealPlan: MEAL_PLANS.find((meal) => meal === text(form, 'mealPlan')) ?? 'room_only',
    minStay: int(form, 'minStay') || 1,
    maxStay: optionalInt(form, 'maxStay'),
    depositPercent: int(form, 'depositPercent'),
    parentId: parent && parent !== NONE ? parent : null,
    adjustPercent: Number(text(form, 'adjustPercent') || 0),
    cancellationPolicy: policyOf(form),
  };
};
