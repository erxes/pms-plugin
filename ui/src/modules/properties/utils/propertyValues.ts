import { timeOf } from '~/components/DateRows.tsx';
import type { Inputs } from '~/lib/api.ts';
import { list, optional, optionalInt, optionalNumber, text } from '~/lib/form.ts';
import { GUEST_DETAILS } from '@/settings/constants/formOptions.ts';

export const PROPERTY_TYPES = [
  'hotel',
  'resort',
  'camp',
  'apartment',
  'serviced_apartment',
  'guesthouse',
  'other',
] as const satisfies NonNullable<Inputs['property']['create']['type']>[];

export const INHERIT = ['inherit', 'yes', 'no'] as const;

const tri = (form: FormData, name: string) => {
  const value = text(form, name);

  return value === 'inherit' || value === '' ? null : value === 'yes';
};

export const triOf = (value: boolean | null | undefined) => {
  if (value === null || value === undefined) return 'inherit';

  return value ? 'yes' : 'no';
};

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

export const rulesOf = (form: FormData) => ({
  holdMinutes: optionalInt(form, 'holdMinutes'),
  checkInTime: timeOf(form, 'checkInTime'),
  checkOutTime: timeOf(form, 'checkOutTime'),
  taxPercent: optionalNumber(form, 'taxPercent'),
  taxIncluded: tri(form, 'taxIncluded'),
  requireInspection: tri(form, 'requireInspection'),
  dayClosesAt: timeOf(form, 'dayClosesAt'),
  autoNoShow: tri(form, 'autoNoShow'),
  requiredGuestDetails:
    text(form, 'guestDetailsMode') === 'own'
      ? GUEST_DETAILS.filter((detail) => form.getAll('requiredGuestDetails').includes(detail))
      : null,
  reservationPrefix: optional(form, 'reservationPrefix')?.toUpperCase() ?? null,
  folioPrefix: optional(form, 'folioPrefix')?.toUpperCase() ?? null,
  maintenancePrefix: optional(form, 'maintenancePrefix')?.toUpperCase() ?? null,
  checkPrefix: optional(form, 'checkPrefix')?.toUpperCase() ?? null,
});
