import { text } from '~/lib/form.ts';

export const newGuestOf = (form: FormData) => ({
  firstName: text(form, 'firstName'),
  lastName: text(form, 'lastName'),
  phone: text(form, 'phone'),
  email: text(form, 'email'),
});

export const splitName = (name: string) => {
  const [firstName = '', ...rest] = name.split(/\s+/).filter(Boolean);

  return { firstName, lastName: rest.join(' ') };
};
