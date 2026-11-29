import { fromAmountInput } from 'erxes-ui';
import { optional, text } from '~/lib/form.ts';
import { daysOf } from '@/rates/utils/formChoices.ts';

export const fieldsOf = (form: FormData, currency: string) => ({
  roomTypeId: text(form, 'roomTypeId'),
  amount: fromAmountInput(text(form, 'amount'), currency),
  extraAdult: fromAmountInput(text(form, 'extraAdult'), currency),
  extraChild: fromAmountInput(text(form, 'extraChild'), currency),
  dateFrom: optional(form, 'dateFrom'),
  dateTo: optional(form, 'dateTo'),
  daysOfWeek: daysOf(form),
});

export const adjusted = (amount: number, adjust: number) =>
  Math.max(Math.round(amount * (1 + adjust / 100)), 0);
