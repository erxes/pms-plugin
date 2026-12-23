import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { addDays } from '#/lib/dates.ts';
import { Id } from '#/lib/validation.ts';
import { reads } from '#/orpc.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { loadProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import { dailyOf, Day, totalOf } from '../queries/daily.ts';
import { Pace, paceOf, RoomTypeFigures, roomTypesOf } from '../queries/forecast.ts';

const FORECAST_DAYS = [7, 14, 30, 90, 180, 365] as const;

const ForecastDay = Day.extend(Pace.omit({ day: true }).shape);

export const forecast = reads(PERMISSIONS.reportView)
  .use(inProperty())
  .route({
    summary:
      'Forecast a property for the next 7, 14, 30, 90, 180 or 365 nights from tomorrow, from the reservations on the books: occupancy, room revenue in minor units, tentative room nights on pending reservations, pickup over the last 7 days and pace against a year earlier',
  })
  .input(z.object({ propertyId: Id, days: z.literal(FORECAST_DAYS) }))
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
    const from = addDays(today, 1);
    const period = { propertyId: property.id, from, to: addDays(from, input.days) };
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
      from,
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
