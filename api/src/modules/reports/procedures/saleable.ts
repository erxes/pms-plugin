import { asc } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { roomTypes } from '#/db/schema/property.ts';
import { Day, Id } from '#/lib/validation.ts';
import { reads } from '#/orpc.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { nextHoldChange, nightsOfProperty } from '#/modules/inventory/queries/availability.ts';
import { calendarFilters } from '#/modules/inventory/queries/calendar.ts';
import { Night } from '#/modules/inventory/types/availability.ts';
import { periodEnd } from '../queries/daily.ts';

const SaleableNight = Night.omit({ roomTypeId: true });

export const saleable = reads([PERMISSIONS.reportView, PERMISSIONS.reservationView])
  .use(inProperty())
  .route({
    summary:
      'Count the rooms left to sell per room type and night over YYYY-MM-DD from..to (inclusive, max 366 nights): sellable rooms, blocked, sold, held and available, the same figures as the calendar; available is negative on an oversold night',
  })
  .input(
    z
      .object({ propertyId: Id, from: Day, to: Day })
      .refine(({ from, to }) => from <= to, { message: 'to is before from', path: ['to'] }),
  )
  .output(
    z.object({
      roomTypes: z.array(
        z.object({ roomTypeId: Id, name: z.string(), nights: z.array(SaleableNight) }),
      ),
      /** Milliseconds until a hold on these nights stops keeping rooms, or null. */
      nextChangeIn: z.int().nullable(),
    }),
  )
  .handler(async ({ input: { propertyId, from, to }, context: { tx } }) => {
    const range = { propertyId, from, to: periodEnd(from, to) };

    const types = await tx
      .select({ id: roomTypes.id, name: roomTypes.name })
      .from(roomTypes)
      .where(calendarFilters(tx, range).roomType)
      .orderBy(asc(roomTypes.name));

    if (types.length === 0) return { roomTypes: [], nextChangeIn: null };

    const nights = await nightsOfProperty(tx, {
      ...range,
      roomTypeIds: types.map((type) => type.id),
    });

    return {
      roomTypes: types.map((type) => ({
        roomTypeId: type.id,
        name: type.name,
        nights: nights
          .filter((night) => night.roomTypeId === type.id)
          .map(({ roomTypeId: _type, ...night }) => night),
      })),
      nextChangeIn: await nextHoldChange(tx, range),
    };
  });
