import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { addDays } from '#/lib/dates.ts';
import { fail } from '#/lib/errors.ts';
import { Day as DayInput, Id } from '#/lib/validation.ts';
import { reads } from '#/orpc.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { loadProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import { dailyOf, Day, periodEnd, totalOf } from '../queries/daily.ts';
import { Pace, paceOf, RoomTypeFigures, roomTypesOf } from '../queries/forecast.ts';

const FORECAST_DAYS = [7, 14, 30, 90, 180, 365] as const;

const ForecastDay = Day.extend(Pace.omit({ day: true }).shape);

const Ahead = z.union([
  z.object({ propertyId: Id, days: z.literal(FORECAST_DAYS) }),
  z.object({ propertyId: Id, from: DayInput, to: DayInput }),
]);

/** The nights asked for, the last one exclusive: so many from tomorrow, or the dates given. */
const periodOf = (input: z.infer<typeof Ahead>, tomorrow: string) => {
  if ('days' in input) return { from: tomorrow, to: addDays(tomorrow, input.days) };

  if (input.from < tomorrow) {
    throw fail('FORECAST_PAST', 'A forecast starts tomorrow or later', { from: tomorrow });
  }

  return { from: input.from, to: periodEnd(input.from, input.to) };
};

export const forecast = reads(PERMISSIONS.reportView)
  .use(inProperty())
  .route({
    summary:
      'Forecast a property for the next 7, 14, 30, 90, 180 or 365 nights from tomorrow (days), or for the nights YYYY-MM-DD from..to (inclusive, tomorrow or later, max 366 nights), from the reservations on the books: occupancy, room revenue in minor units, tentative room nights on pending reservations, pickup over the last 7 days and pace against a year earlier',
  })
  .input(Ahead)
  .output(
    z.object({
      currency: z.string(),
      from: z.string(),
      to: z.string(),
      days: z.array(ForecastDay),
      total: ForecastDay.omit({ day: true }),
      roomTypes: z.array(RoomTypeFigures),
    }),
  )
  .handler(async ({ input, context: { tx } }) => {
    const property = await loadProperty(tx, input.propertyId);
    const { today, occupancyBase } = await rulesFor(tx, property);
    const period = { propertyId: property.id, ...periodOf(input, addDays(today, 1)) };
    const nights = await dailyOf(tx, { ...period, base: occupancyBase });
    const pace = await paceOf(tx, period);
    const paceOn = new Map(pace.map((row) => [row.day, row]));

    const days = nights.map((night) => ({
      ...night,
      tentative: paceOn.get(night.day)?.tentative ?? 0,
      pickedUp: paceOn.get(night.day)?.pickedUp ?? 0,
      cancelled: paceOn.get(night.day)?.cancelled ?? 0,
      lastYear: paceOn.get(night.day)?.lastYear ?? 0,
    }));

    return {
      currency: property.currency,
      from: period.from,
      to: addDays(period.to, -1),
      days,
      total: {
        ...totalOf(nights, occupancyBase),
        tentative: pace.reduce((sum, row) => sum + row.tentative, 0),
        pickedUp: pace.reduce((sum, row) => sum + row.pickedUp, 0),
        cancelled: pace.reduce((sum, row) => sum + row.cancelled, 0),
        lastYear: pace.reduce((sum, row) => sum + row.lastYear, 0),
      },
      roomTypes: await roomTypesOf(tx, { ...period, base: occupancyBase }),
    };
  });
