import { text } from '~/lib/form.ts';
import { NONE } from '@/rates/constants/rateOptions.ts';

/** The weekdays ticked in a form, or null for every day: none or all of them ticked. */
export const daysOf = (form: FormData) => {
  const days = form
    .getAll('daysOfWeek')
    .map((value) => (typeof value === 'string' ? Number.parseInt(value, 10) : -1))
    .filter((day) => day >= 0 && day <= 6);

  return days.length && days.length < 7 ? days : null;
};

/** The id a select picked, or null when it was left empty or on its "none" choice. */
export const chosenId = (form: FormData, name: string) => {
  const value = text(form, name);

  return value && value !== NONE ? value : null;
};
