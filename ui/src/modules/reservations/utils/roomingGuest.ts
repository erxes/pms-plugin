import { newGuestOf } from '@/guests/utils/newGuestOf.ts';
import { text } from '~/lib/form.ts';

export const roomingGuestOf = (form: FormData, prefix: string) => {
  const customerId = text(form, `${prefix}customerId`);

  if (customerId) return { customerId };
  const guest = newGuestOf(form, prefix);

  return guest.firstName ? guest : null;
};
