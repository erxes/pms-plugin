import { fromAmountInput } from 'erxes-ui';
import type { Outputs } from '~/lib/api.ts';
import { int, list, optional, optionalInt, pick, text } from '~/lib/form.ts';
import { timeOf } from '~/components/DateRows.tsx';

export type Rule = Outputs['pricingRule']['get'];

export type PricingSettings = Rule['settings'];

export const KINDS = ['room', 'restaurant', 'service'] as const;
export const METHODS = ['percent', 'amount', 'fixed'] as const;
export const QUANTITIES = ['minimum', 'exact', 'every'] as const;
export const MOMENTS = ['checkout', 'orderCreated', 'either'] as const;

const selected = (form: FormData, name: string) =>
  form.getAll(name).filter((value): value is string => typeof value === 'string' && value !== '');

export const ruleFields = (form: FormData, currency: string) => {
  const kind = pick(KINDS, text(form, 'kind'), 'room');
  const method = pick(METHODS, text(form, 'method'), 'percent');

  const forRooms = (name: string) => (kind === 'room' ? selected(form, name) : []);

  const settings: PricingSettings = {
    method,
    value:
      method === 'percent'
        ? Number(text(form, 'value'))
        : fromAmountInput(text(form, 'value'), currency),
    productIds: selected(form, 'productIds'),
    excludedProductIds: selected(form, 'excludedProductIds'),
    customerIds: forRooms('customerIds'),
    customerTagIds: forRooms('customerTagIds'),
    companyIds: forRooms('companyIds'),
    segmentIds: forRooms('segmentIds'),
    companyTagIds: forRooms('companyTagIds'),
    companySegmentIds: forRooms('companySegmentIds'),
    excludedCustomerTagIds: forRooms('excludedCustomerTagIds'),
    excludedCompanyTagIds: forRooms('excludedCompanyTagIds'),
    categoryId: kind === 'restaurant' ? optional(form, 'categoryId') : null,
    quantityMode: pick(QUANTITIES, text(form, 'quantityMode'), 'minimum'),
    quantity: int(form, 'quantity'),
    minSubtotal: fromAmountInput(text(form, 'minSubtotal') || '0', currency),
    minDaysAhead: kind === 'room' ? optionalInt(form, 'minDaysAhead') : null,
    startDate: optional(form, 'startDate'),
    endDate: optional(form, 'endDate'),
    moment: pick(MOMENTS, text(form, 'moment'), 'checkout'),
    windows: selected(form, 'window').map((key) => ({
      weekdays: selected(form, `weekdays-${key}`).map(Number),
      months: list(form, `months-${key}`).map(Number),
      monthDays: list(form, `monthDays-${key}`).map(Number),
      start: timeOf(form, `start-${key}`),
      end: timeOf(form, `end-${key}`),
    })),
    closedDates: selected(form, 'closedDate'),
  };

  return { name: text(form, 'name'), kind, settings };
};
