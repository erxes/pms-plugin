import { z } from 'zod';
import { Day, Id, Money, Percent, TimeOfDay } from '#/lib/validation.ts';

const Window = z
  .object({
    weekdays: z.array(z.int().min(0).max(6)).max(7).default([]),
    monthDays: z.array(z.int().min(1).max(31)).max(31).default([]),
    months: z.array(z.int().min(1).max(12)).max(12).default([]),
    start: TimeOfDay.nullable().default(null),
    end: TimeOfDay.nullable().default(null),
  })
  .refine(
    ({ start, end }) =>
      (start === null && end === null) || (start !== null && end !== null && start !== end),
    'Choose all day or two different times',
  );

export const PricingSettings = z
  .object({
    method: z.enum(['fixed', 'amount', 'percent']),
    value: z.number().nonnegative(),
    productIds: z.array(Id).max(500).default([]),
    excludedProductIds: z.array(Id).max(500).default([]),
    categoryId: Id.nullable().default(null),
    quantityMode: z.enum(['minimum', 'exact', 'every']).default('minimum'),
    quantity: z.int().positive().default(1),
    minSubtotal: Money.default(0),
    /** Rooms only: the booking is made at least this many days before arrival. */
    minDaysAhead: z.int().min(1).max(730).nullable().default(null),
    /** Rooms only: for these guests alone. A guest who is any one of them gets the price. */
    customerIds: z.array(Id).max(500).default([]),
    customerTagIds: z.array(Id).max(100).default([]),
    /** Saved customer views in erxes (segments) the guest is in. */
    segmentIds: z.array(Id).max(20).default([]),
    /** Companies the guest works at, their tags, and saved company views they are in. */
    companyIds: z.array(Id).max(500).default([]),
    companyTagIds: z.array(Id).max(100).default([]),
    companySegmentIds: z.array(Id).max(20).default([]),
    /** Rooms only: a guest with one of these tags, or at a company with one, never gets it. */
    excludedCustomerTagIds: z.array(Id).max(100).default([]),
    excludedCompanyTagIds: z.array(Id).max(100).default([]),
    startDate: Day.nullable().default(null),
    endDate: Day.nullable().default(null),
    moment: z.enum(['checkout', 'orderCreated', 'either']).default('checkout'),
    windows: z.array(Window).max(32).default([]),
    closedDates: z.array(Day).max(366).default([]),
  })
  .refine(({ startDate, endDate }) => !startDate || !endDate || startDate <= endDate, {
    path: ['endDate'],
    message: 'End on or after the start date',
  })
  .refine(
    ({ method, value }) => (method === 'percent' ? Percent : Money).safeParse(value).success,
    {
      path: ['value'],
      message: 'Use a percentage from 0 to 100 or a whole amount in minor currency units',
    },
  );

export type PricingSettings = z.infer<typeof PricingSettings>;
