import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { Day as DayInput, Id } from '#/lib/validation.ts';
import { reads } from '#/orpc.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { loadProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import { periodEnd } from '../queries/daily.ts';
import { RoomTypeFigures, roomTypesOf } from '../queries/forecast.ts';
import { Payment, paymentsOf, Stays, staysOf } from '../queries/sales.ts';
import { StaffRow, staffOf } from '../queries/staff.ts';

const PeriodInput = z.object({ propertyId: Id, from: DayInput, to: DayInput });

export const sales = reads(PERMISSIONS.reportView)
  .use(inProperty())
  .route({
    summary:
      'Report what a property sold over YYYY-MM-DD from..to (inclusive, max 366 days): each room type, money taken by method, and the arrivals with their length of stay and returning guests',
  })
  .input(PeriodInput)
  .output(
    z.object({
      currency: z.string(),
      roomTypes: z.array(RoomTypeFigures),
      payments: z.array(Payment),
      stays: Stays,
    }),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    const end = periodEnd(input.from, input.to);
    const property = await loadProperty(tx, input.propertyId);
    const { occupancyBase } = await rulesFor(tx, member, property);
    const window = { propertyId: property.id, from: input.from, to: end };

    return {
      currency: property.currency,
      roomTypes: await roomTypesOf(tx, { ...window, base: occupancyBase }),
      payments: await paymentsOf(tx, window, property.timezone),
      stays: await staysOf(tx, window),
    };
  });

export const staff = reads(PERMISSIONS.reportView)
  .use(inProperty())
  .route({
    summary:
      'Report what each member did at a property over YYYY-MM-DD from..to (inclusive, max 366 days): check-ins, check-outs, payments taken, rooms cleaned and repairs finished',
  })
  .input(PeriodInput)
  .output(z.object({ currency: z.string(), members: z.array(StaffRow) }))
  .handler(async ({ input, context: { tx } }) => {
    const end = periodEnd(input.from, input.to);
    const property = await loadProperty(tx, input.propertyId);

    return {
      currency: property.currency,
      members: await staffOf(
        tx,
        { propertyId: property.id, from: input.from, to: end },
        property.timezone,
      ),
    };
  });
