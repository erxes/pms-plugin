import { and, eq, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { properties } from '#/db/schema/property.ts';
import { reservationNumberSequences, reservations } from '#/db/schema/reservations.ts';
import { found } from '#/lib/errors.ts';
import { dayIn } from '#/lib/dates.ts';
import { settingsFor } from '#/modules/settings/services/settings.ts';
import { numberAround, spellNumber } from '../rules/number.ts';

/** The highest counter among the property's numbers that read `head`, digits, `tail`. */
const lastNumber = async (
  tx: Tx,
  propertyId: string,
  { head, tail }: ReturnType<typeof numberAround>,
) => {
  const counter = sql`substr(${reservations.number}, length(${head}) + 1, greatest(length(${reservations.number}) - length(${head}) - length(${tail}), 0))`;

  const [last] = await tx
    .select({ top: sql<string | null>`max((${counter})::numeric)::text` })
    .from(reservations)
    .where(
      and(
        eq(reservations.propertyId, propertyId),
        sql`left(${reservations.number}, length(${head})) = ${head}`,
        sql`right(${reservations.number}, length(${tail})) = ${tail}`,
        sql`${counter} ~ '^[0-9]+$'`,
      ),
    );

  return Number(last?.top ?? 0);
};

/**
 * The next reservation number of a property for a booking made at `at` (now, or an imported
 * booking's original time), by the property's prefix and format. Each property counts on its
 * own, and its numbers are unique within it. Holds the property's settings row until the
 * transaction ends (the one lock every number draw takes, see `nextNumber`), so two of its
 * bookings never take the same number. The counter starts above the property's numbers that
 * match the format and keeps counting when its prefix changes.
 */
export const nextReservationNumber = async (tx: Tx, booking: { propertyId: string; at?: Date }) => {
  const {
    reservationPrefix: prefix,
    reservationNumberFormat: format,
    reservationNumberDigits: digits,
  } = await settingsFor(tx, booking.propertyId, true);

  const [place] = await tx
    .select({ orgId: properties.orgId, code: properties.code, timezone: properties.timezone })
    .from(properties)
    .where(eq(properties.id, booking.propertyId));

  const { orgId, code, timezone } = found(place, 'property');
  const parts = { prefix, property: code, day: dayIn(timezone, booking.at ?? new Date()) };

  // The sequence's period: the format with the day filled in, so a new prefix keeps counting.
  const scope = JSON.stringify(
    numberAround(format, { ...parts, prefix: '{prefix}', property: '{property}' }),
  );

  const last = await lastNumber(tx, booking.propertyId, numberAround(format, parts));

  const [sequence] = await tx
    .insert(reservationNumberSequences)
    .values({ orgId, propertyId: booking.propertyId, scope, counter: last + 1 })
    .onConflictDoUpdate({
      target: [
        reservationNumberSequences.orgId,
        reservationNumberSequences.propertyId,
        reservationNumberSequences.scope,
      ],
      set: {
        counter: sql`greatest(${reservationNumberSequences.counter} + 1, excluded.counter)`,
      },
    })
    .returning({ counter: reservationNumberSequences.counter });

  if (!sequence) throw new Error('Reservation number sequence was not saved');

  return spellNumber(format, digits, { ...parts, counter: sequence.counter });
};
