import type { Inputs } from '~/lib/api.ts';
import { list, text } from '~/lib/form.ts';

export const PROPERTY_TYPES = [
  'hotel',
  'resort',
  'camp',
  'apartment',
  'serviced_apartment',
  'guesthouse',
  'other',
] as const satisfies NonNullable<Inputs['property']['create']['type']>[];

export const identityOf = (form: FormData) => ({
  code: text(form, 'code'),
  name: text(form, 'name'),
  type: PROPERTY_TYPES.find((type) => type === text(form, 'type')) ?? 'hotel',
  timezone: text(form, 'timezone'),
  currency: text(form, 'currency').toUpperCase(),
});

export const contactOf = (form: FormData) => ({
  address: text(form, 'address'),
  city: text(form, 'city'),
  region: text(form, 'region'),
  postalCode: text(form, 'postalCode'),
  country: text(form, 'country'),
  phone: text(form, 'phone'),
  email: text(form, 'email'),
});

export const aboutOf = (form: FormData) => ({
  description: form.has('description') ? text(form, 'description') : undefined,
  amenities: list(form, 'amenities'),
  policies: text(form, 'policies'),
});
