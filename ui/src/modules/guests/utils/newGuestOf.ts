import { text } from '~/lib/form.ts';

export const newGuestOf = (form: FormData, prefix = '') => ({
  firstName: text(form, `${prefix}firstName`),
  lastName: text(form, `${prefix}lastName`),
  phone: text(form, `${prefix}phone`),
  email: text(form, `${prefix}email`),
});

export const splitName = (name: string) => {
  const [firstName = '', ...rest] = name.split(/\s+/).filter(Boolean);

  return { firstName, lastName: rest.join(' ') };
};
