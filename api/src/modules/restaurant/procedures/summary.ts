import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { reads } from '#/orpc.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { todayIn } from '#/lib/dates.ts';
import { FOLIO_PAYMENT_METHODS } from '#/db/schema/folios.ts';
import { Day, Id } from '#/lib/validation.ts';
import { inProperty, outletsOf } from '#/modules/access/scope.ts';
import {
  byHourOn,
  byMethodOn,
  byOutletOn,
  openNow,
  topItemsOn,
  totalsOn,
} from '../queries/summary.ts';

const Summary = z.object({
  day: z.string(),
  currency: z.string(),
  sales: z.int(),
  discounts: z.int(),
  checks: z.int(),
  covers: z.int(),
  toRooms: z.int(),
  voided: z.int(),
  openChecks: z.int(),
  openTotal: z.int(),
  topItems: z.array(z.object({ name: z.string(), quantity: z.int(), amount: z.int() })),
  byOutlet: z.array(
    z.object({ outletId: z.string(), name: z.string(), sales: z.int(), checks: z.int() }),
  ),
  byHour: z.array(z.object({ hour: z.int(), sales: z.int() })),
  byMethod: z.array(z.object({ method: z.enum(FOLIO_PAYMENT_METHODS), amount: z.int() })),
});

/**
 * A property's restaurants on one day, in its time zone: what closed checks sold before tax, what
 * sold most, by outlet, by hour and by how it was paid, and what is open now.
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
    const open = await openNow(tx, place);

    return {
      day,
      currency: place.currency,
      ...(await totalsOn(tx, place, day)),
      openChecks: open.count,
      openTotal: open.total,
      topItems: await topItemsOn(tx, place, day),
      byOutlet: await byOutletOn(tx, place, day),
      byHour: await byHourOn(tx, place, day),
      byMethod: await byMethodOn(tx, place, day),
    };
  });
