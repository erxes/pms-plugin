import { int, list, optionalInt, text } from '~/lib/form.ts';
import { ROOM_TYPE_STATUSES } from '@/properties/constants/roomTypes.ts';

export const fieldsOf = (form: FormData) => ({
  code: text(form, 'code'),
  name: text(form, 'name'),
  description: form.has('description') ? text(form, 'description') : undefined,
  baseOccupancy: int(form, 'baseOccupancy'),
  maxAdults: int(form, 'maxAdults'),
  maxChildren: int(form, 'maxChildren'),
  maxOccupancy: int(form, 'maxOccupancy'),
  bedConfiguration: text(form, 'bedConfiguration'),
  sizeSqm: optionalInt(form, 'sizeSqm'),
  amenities: list(form, 'amenities'),
  status: ROOM_TYPE_STATUSES.find((status) => status === text(form, 'status')) ?? 'active',
});
