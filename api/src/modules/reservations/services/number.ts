import { and, eq, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { properties, settings } from '#/db/schema/property.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { found } from '#/lib/errors.ts';
import { dayIn } from '#/lib/dates.ts';
import { settingsOf } from '#/modules/settings/procedures/settings.ts';
import { numberAround, spellNumber } from '../rules/number.ts';

/**
 * The next reservation number for a booking made at `at` (now, or an imported booking's
 * original time). Holds the settings row until the transaction ends, so two bookings never
 * take the same number. The counter continues from the highest number already spelled the
 * same way, which also keeps imported history from colliding with new bookings.
 */
export const nextReservationNumber = async (
  tx: Tx,
  org: string,
  booking: { propertyId: string; at?: Date },
) => {
  await settingsOf(tx, org);

  const [rules] = await tx
    .select({
      prefix: settings.reservationPrefix,
      format: settings.reservationNumberFormat,
      digits: settings.reservationNumberDigits,
    })
    .from(settings)
    .for('update');

  const [place] = await tx
    .select({ code: properties.code, timezone: properties.timezone })
    .from(properties)
    .where(eq(properties.id, booking.propertyId));

  const { prefix, format, digits } = found(rules, 'settings');
  const { code, timezone } = found(place, 'property');
  const parts = { prefix, property: code, day: dayIn(timezone, booking.at ?? new Date()) };
  const { head, tail } = numberAround(format, parts);
  const counter = sql`substr(${reservations.number}, ${head.length + 1}, greatest(length(${reservations.number}) - ${head.length + tail.length}, 0))`;

  const [last] = await tx
    .select({ top: sql<string | null>`max((${counter})::numeric)::text` })
    .from(reservations)
    .where(
      and(
        sql`left(${reservations.number}, ${head.length}) = ${head}`,
        sql`right(${reservations.number}, ${tail.length}) = ${tail}`,
        sql`${counter} ~ '^[0-9]+$'`,
      ),
    );

  return spellNumber(format, digits, { ...parts, counter: Number(last?.top ?? 0) + 1 });
};
