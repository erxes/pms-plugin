import { requestedStart } from '@/services/utils/serviceOrder.ts';
import { text } from '~/lib/form.ts';

/** A typed day and time, read as the clock of the property in `timezone`. */
export const whenOf = (form: FormData, name: string, timezone: string | undefined) => {
  const value = text(form, name);

  if (!value) return null;

  return timezone ? requestedStart(value, timezone) : new Date(value);
};
