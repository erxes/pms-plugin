import { and, eq, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { properties, settings } from '#/db/schema/property.ts';
import { reservationNumberSequences, reservations } from '#/db/schema/reservations.ts';
import { found } from '#/lib/errors.ts';
import { dayIn } from '#/lib/dates.ts';
import { settingsOf } from '#/modules/settings/procedures/settings.ts';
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
 * original time). Holds the settings row until the transaction ends, so two bookings never
 * take the same number. The counter starts above matching legacy numbers and stays shared
 * when a property uses its own prefix.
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
    .select({
      code: properties.code,
      timezone: properties.timezone,
      ownPrefix: properties.reservationPrefix,
    })
    .from(properties)
    .where(eq(properties.id, booking.propertyId));

  const { prefix, format, digits } = found(rules, 'settings');
  const { code, timezone, ownPrefix } = found(place, 'property');

  const parts = {
    prefix: ownPrefix ?? prefix,
    property: code,
    day: dayIn(timezone, booking.at ?? new Date()),
  };

  const rendered = ownPrefix && !format.includes('{prefix}') ? `{prefix}-${format}` : format;
  const workspaceParts = { ...parts, prefix, property: '{property}' };
  const scope = JSON.stringify(numberAround(format, { ...workspaceParts, prefix: '{prefix}' }));
  const legacy = await lastNumber(tx, numberAround(format, workspaceParts));

  const existing =
    ownPrefix || format.includes('{property}')
      ? await lastNumber(tx, numberAround(rendered, parts))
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

  return spellNumber(rendered, digits, { ...parts, counter: sequence.counter });
};
