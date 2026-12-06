import { and, asc, eq, gt, inArray, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { HORIZON_DAYS } from '#/modules/channels/adapter.ts';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { rooms } from '#/db/schema/property.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { addDays, daysBetween } from '#/lib/dates.ts';
import { fail } from '#/lib/errors.ts';
import { Day, Id } from '#/lib/validation.ts';
import { reads } from '#/orpc.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { loadProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import {
  databaseNow,
  keepsItsRoom,
  ReservationListed,
  selectListed,
} from '#/modules/reservations/models/model.ts';
import { oversoldNights } from '../queries/oversold.ts';

const Short = z.object({ roomTypeId: z.string(), night: z.string(), short: z.int() });

type Short = z.infer<typeof Short>;

/**
 * The reservations holding a room of an oversold type on an oversold night: the room's type
 * once one is assigned, else the type booked. A guest in house past check-out holds tonight.
 */
const involvedIn = async (tx: Tx, propertyId: string, nights: Short[], today: string) => {
  const first = nights[0];
  const last = nights.at(-1);

  if (!first || !last) return [];

  const sellers = await tx
    .select({
      id: reservations.id,
      status: reservations.status,
      heldUntil: reservations.heldUntil,
      checkIn: reservations.checkIn,
      checkOut: reservations.checkOut,
      roomTypeId: sql<string>`coalesce(${rooms.roomTypeId}, ${reservations.roomTypeId})`,
    })
    .from(reservations)
    .leftJoin(rooms, eq(rooms.id, reservations.roomId))
    .where(
      and(
        eq(reservations.propertyId, propertyId),
        inArray(reservations.status, ['pending', 'confirmed', 'checked_in']),
        lt(reservations.checkIn, addDays(last.night, 1)),
        or(gt(reservations.checkOut, first.night), eq(reservations.status, 'checked_in')),
      ),
    );

  const now = await databaseNow(tx);

  const ids = sellers
    .filter((seller) => {
      const end =
        seller.status === 'checked_in' && seller.checkOut < today
          ? addDays(today, 1)
          : seller.checkOut;

      return (
        keepsItsRoom(seller, now) &&
        nights.some(
          (night) =>
            night.roomTypeId === seller.roomTypeId &&
            seller.checkIn <= night.night &&
            night.night < end,
        )
      );
    })
    .map((seller) => seller.id);

  if (!ids.length) return [];

  return selectListed(tx)
    .where(inArray(reservations.id, ids))
    .orderBy(asc(reservations.checkIn), asc(reservations.id));
};

const oversold = reads(PERMISSIONS.reservationView)
  .use(inProperty())
  .route({
    summary:
      'Nights a room type sold more rooms than it has (YYYY-MM-DD, from today for 500 days by default), with the reservations involved',
  })
  .input(z.object({ propertyId: Id, from: Day.optional(), to: Day.optional() }))
  .output(z.object({ nights: z.array(Short), reservations: z.array(ReservationListed) }))
  .handler(async ({ input, context: { tx } }) => {
    const property = await loadProperty(tx, input.propertyId);
    const { today } = await rulesFor(tx, property);
    const from = input.from ?? today;
    const to = input.to ?? addDays(from, HORIZON_DAYS);
    const days = daysBetween(from, to);

    if (days < 1 || days > HORIZON_DAYS) {
      throw fail('TOO_MANY_DAYS', `Check 1 to ${HORIZON_DAYS} days`, { max: HORIZON_DAYS });
    }

    const nights = (await oversoldNights(tx, { propertyId: property.id, from, to })).toSorted(
      (a, b) => a.night.localeCompare(b.night),
    );

    return { nights, reservations: await involvedIn(tx, property.id, nights, today) };
  });

export const oversoldProcedures = { oversold };
