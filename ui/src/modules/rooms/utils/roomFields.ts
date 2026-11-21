import { checked, text } from '~/lib/form.ts';

export const fieldsOf = (form: FormData) => ({
  roomTypeId: text(form, 'roomTypeId'),
  number: text(form, 'number'),
  building: text(form, 'building'),
  floor: text(form, 'floor'),
  sellable: checked(form, 'sellable'),
  notes: text(form, 'notes'),
});
