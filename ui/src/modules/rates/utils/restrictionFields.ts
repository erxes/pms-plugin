import { checked, optionalInt, pick, text } from '~/lib/form.ts';
import { RESTRICTION_SCOPES } from '@/rates/constants/rateOptions.ts';
import { chosenId, daysOf } from '@/rates/utils/formChoices.ts';

/** A restriction's fields from its form, every one of them, since an update replaces the row. */
export const restrictionFieldsOf = (form: FormData) => ({
  dateFrom: text(form, 'dateFrom'),
  dateTo: text(form, 'dateTo'),
  daysOfWeek: daysOf(form),
  stopSell: checked(form, 'stopSell'),
  closedToArrival: checked(form, 'closedToArrival'),
  closedToDeparture: checked(form, 'closedToDeparture'),
  minStay: optionalInt(form, 'minStay'),
  maxStay: optionalInt(form, 'maxStay'),
  roomTypeId: chosenId(form, 'roomTypeId'),
  ratePlanId: chosenId(form, 'ratePlanId'),
  appliesTo: pick(RESTRICTION_SCOPES, text(form, 'appliesTo'), 'everywhere'),
});
