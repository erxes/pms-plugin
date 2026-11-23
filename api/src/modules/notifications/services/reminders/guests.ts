import { and, asc, eq, isNotNull } from 'drizzle-orm';
import { roomTypes } from '#/db/schema/property.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { addDays } from '#/lib/dates.ts';
import { stayLine } from '#/modules/notifications/queries/facts.ts';
import type { GuestRule } from '#/modules/notifications/rules/guestRules.ts';
import type { GuestNote } from '../guests.ts';
import { type Place, within } from './context.ts';

const GUEST = ['10:00', '14:00'] as const;
const GUESTS_AT_ONCE = 500;

export const arrivingTomorrow = async (place: Place, rule: GuestRule): Promise<GuestNote[]> => {
  if (!within(place.time, GUEST)) return [];

  const rows = await place.tx
    .select({
      id: reservations.id,
      number: reservations.number,
      checkIn: reservations.checkIn,
      checkOut: reservations.checkOut,
      customerId: reservations.customerId,
      roomType: roomTypes.name,
    })
    .from(reservations)
    .innerJoin(roomTypes, eq(roomTypes.id, reservations.roomTypeId))
    .where(
      and(
        eq(reservations.propertyId, place.property.id),
        eq(reservations.status, 'confirmed'),
        eq(reservations.checkIn, addDays(place.day, 1)),
        isNotNull(reservations.customerId),
      ),
    )
    .orderBy(asc(reservations.number))
    .limit(GUESTS_AT_ONCE);

  return rows.flatMap((row) =>
    row.customerId
      ? [
          {
            key: 'pms.guest.arriving' as const,
            dedupeKey: `pms.guest.arriving:${row.id}:${row.checkIn}`,
            rule,
            customerId: row.customerId,
            reservationId: row.id,
            propertyId: place.property.id,
            title: `${place.property.name}: see you tomorrow, booking ${row.number}`,
            body: `${stayLine({ ...row, property: place.property.name })} · Check-in from ${place.checkInTime}`,
          },
        ]
      : [],
  );
};
