import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { reads } from '#/orpc.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { addDays, DAY_MS, todayIn } from '#/lib/dates.ts';
import { FOLIO_PAYMENT_METHODS } from '#/db/schema/folios.ts';
import { Day, Id } from '#/lib/validation.ts';
import { inProperty, outletsOf } from '#/modules/access/scope.ts';
import {
  byHourIn,
  byOutletIn,
  paymentsIn,
  totalsIn,
  type Window,
} from '#/modules/reports/queries/restaurant.ts';
import { itemsIn } from '#/modules/reports/queries/restaurantDetail.ts';
import { openNow } from '../queries/summary.ts';

const TOP_ITEMS = 8;

/** The overview lists what sold most by count, then by amount, unlike the report's by-amount list. */
const soldMost = <T extends { quantity: number; amount: number }>(items: readonly T[]) =>
  items.toSorted((a, b) => b.quantity - a.quantity || b.amount - a.amount).slice(0, TOP_ITEMS);

const Hour = z.object({ hour: z.int(), sales: z.int() });

const Summary = z.object({
  day: z.string(),
  currency: z.string(),
  sales: z.int(),
  discounts: z.int(),
  checks: z.int(),
  covers: z.int(),
  /** What the checks that counted their guests sold: the only sales a per-guest spend divides. */
  coveredSales: z.int(),
  toRooms: z.int(),
  voided: z.int(),
  voidedAmount: z.int(),
  openChecks: z.int(),
  openTotal: z.int(),
  /** Of the checks open now, those opened 12 hours ago or more. */
  staleOpen: z.object({ count: z.int(), amount: z.int() }),
  /**
   * The same weekday a week before, to set the day beside: on today, only up to this time of day,
   * so a morning is not set against a whole day. `byHour` is the whole day.
   */
  lastWeek: z.object({
    sales: z.int(),
    checks: z.int(),
    covers: z.int(),
    coveredSales: z.int(),
    byHour: z.array(Hour),
  }),
  topItems: z.array(
    z.object({ productId: z.string(), name: z.string(), quantity: z.int(), amount: z.int() }),
  ),
  byOutlet: z.array(
    z.object({ outletId: z.string(), name: z.string(), sales: z.int(), checks: z.int() }),
  ),
  byHour: z.array(Hour),
  byMethod: z.array(z.object({ method: z.enum(FOLIO_PAYMENT_METHODS), amount: z.int() })),
});

const WEEK = 7 * DAY_MS;

/** One day of the property's checks, counted the way the restaurant report counts a period. */
const dayOf = (
  place: { id: string; timezone: string; outletIds: string[] | null },
  day: string,
): Window => ({
  propertyId: place.id,
  from: day,
  end: addDays(day, 1),
  timezone: place.timezone,
  outletIds: place.outletIds,
});

/**
 * A property's restaurants on one day, in its time zone: what closed checks sold before tax, what
 * sold most, by outlet, by hour and by how they were paid, what is open now, and the same weekday
 * a week before. Every figure, payments too, counts a check on the day it closed.
 */
export const summary = reads(PERMISSIONS.checkView)
  .use(inProperty())
  .route({
    summary:
      "Add up a property's restaurant day: sales by item, outlet and hour, and payments by method",
  })
  .input(z.object({ propertyId: Id, day: Day.optional() }))
  .output(Summary)
  .handler(async ({ input, context: { tx, member } }) => {
    const place = {
      ...(await loadProperty(tx, input.propertyId)),
      outletIds: await outletsOf(tx, member),
    };

    const day = input.day ?? todayIn(place.timezone);
    const window = dayOf(place, day);
    const before = dayOf(place, addDays(day, -7));
    const totals = await totalsIn(tx, window);
    const soFar = day === todayIn(place.timezone) ? { until: new Date(Date.now() - WEEK) } : {};
    const lastWeek = await totalsIn(tx, { ...before, ...soFar });
    const open = await openNow(tx, place.id, place.outletIds);

    return {
      day,
      currency: place.currency,
      ...totals,
      openChecks: open.count,
      openTotal: open.total,
      staleOpen: { count: open.staleCount, amount: open.staleAmount },
      lastWeek: { ...lastWeek, byHour: await byHourIn(tx, before) },
      topItems: soldMost(await itemsIn(tx, window)),
      byOutlet: await byOutletIn(tx, window),
      byHour: await byHourIn(tx, window),
      byMethod: await paymentsIn(tx, window),
    };
  });
