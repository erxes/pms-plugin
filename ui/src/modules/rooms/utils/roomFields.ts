import { checked, text } from '~/lib/form.ts';

export const roomLocationFields = (form: FormData) => ({
  roomTypeId: text(form, 'roomTypeId'),
  building: text(form, 'building'),
  floor: text(form, 'floor'),
  sellable: checked(form, 'sellable'),
  notes: text(form, 'notes'),
});

export const fieldsOf = (form: FormData) => ({
  ...roomLocationFields(form),
  number: text(form, 'number'),
});
