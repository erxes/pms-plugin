import { fromAmountInput } from 'erxes-ui';
import { optional, text } from '~/lib/form.ts';

const daysOf = (form: FormData) => {
  const days = form
    .getAll('daysOfWeek')
    .map((value) => (typeof value === 'string' ? Number.parseInt(value, 10) : -1))
    .filter((day) => day >= 0 && day <= 6);

  return days.length && days.length < 7 ? days : null;
};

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
