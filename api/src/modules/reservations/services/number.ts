import { and, eq, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { properties } from '#/db/schema/property.ts';
import { reservationNumberSequences, reservations } from '#/db/schema/reservations.ts';
import { found } from '#/lib/errors.ts';
import { dayIn } from '#/lib/dates.ts';
import { settingsFor } from '#/modules/settings/services/settings.ts';
import { numberAround, spellNumber } from '../rules/number.ts';

const lastNumber = async (tx: Tx, { head, tail }: ReturnType<typeof numberAround>) => {
  // Legacy numbers may contain any hotel's code. Read its code from the booking's property.
  const joinsProperty = head.includes('{property}') || tail.includes('{property}');

  const partOf = (value: string) =>
    joinsProperty ? sql`replace(${value}, '{property}', ${properties.code})` : sql`${value}::text`;

  const start = partOf(head);
  const end = partOf(tail);
  const counter = sql`substr(${reservations.number}, length(${start}) + 1, greatest(length(${reservations.number}) - length(${start}) - length(${end}), 0))`;

  const query = tx
    .select({ top: sql<string | null>`max((${counter})::numeric)::text` })
    .from(reservations);

  const matching = and(
    sql`left(${reservations.number}, length(${start})) = ${start}`,
    sql`right(${reservations.number}, length(${end})) = ${end}`,
    sql`${counter} ~ '^[0-9]+$'`,
  );

  const [last] = await (
    joinsProperty ? query.innerJoin(properties, eq(properties.id, reservations.propertyId)) : query
  ).where(matching);

  return Number(last?.top ?? 0);
};

/**
 * The next reservation number for a booking made at `at` (now, or an imported booking's
 * original time), by the property's own prefix and format. Holds the property's settings row
 * until the transaction ends (the first lock every number draw takes, see `nextNumber`), so two
 * of its bookings never take the same number. The counter
 * starts above matching legacy numbers and stays shared across prefixes.
 */
export const nextReservationNumber = async (
  tx: Tx,
  org: string,
  booking: { propertyId: string; at?: Date },
) => {
  const {
    reservationPrefix: prefix,
    reservationNumberFormat: format,
    reservationNumberDigits: digits,
  } = await settingsFor(tx, booking.propertyId, true);

  const [place] = await tx
    .select({ code: properties.code, timezone: properties.timezone })
    .from(properties)
    .where(eq(properties.id, booking.propertyId));

  const { code, timezone } = found(place, 'property');
  const parts = { prefix, property: code, day: dayIn(timezone, booking.at ?? new Date()) };
  const anyProperty = { ...parts, property: '{property}' };
  // The counter stays the organisation's, shared by every prefix, while numbers are unique across it.
  const scope = JSON.stringify(numberAround(format, { ...anyProperty, prefix: '{prefix}' }));
  const legacy = await lastNumber(tx, numberAround(format, anyProperty));

  const existing = format.includes('{property}')
    ? await lastNumber(tx, numberAround(format, parts))
    : legacy;

  const [sequence] = await tx
    .insert(reservationNumberSequences)
    .values({ orgId: org, scope, counter: Math.max(legacy, existing) + 1 })
    .onConflictDoUpdate({
      target: [reservationNumberSequences.orgId, reservationNumberSequences.scope],
      set: {
        counter: sql`greatest(${reservationNumberSequences.counter} + 1, excluded.counter)`,
      },
    })
    .returning({ counter: reservationNumberSequences.counter });

  if (!sequence) throw new Error('Reservation number sequence was not saved');

  return spellNumber(format, digits, { ...parts, counter: sequence.counter });
};
