import { createHash } from 'node:crypto';
import { and, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Tx } from '#/db/client.ts';
import { customers } from '#/db/schema/customers.ts';
import { RESERVATION_STATUSES, reservationGuests, reservations } from '#/db/schema/reservations.ts';
import { STAYED } from '#/modules/reservations/services/imported.ts';
import type { MonthCounts } from '../models/protocol.ts';

/** MTO replaces each month sent, so late check-ins and cancellations correct the counts. */
const MONTHS_SENT = 13;

const NAME_MAX = 100;

/** A reservation counts once its guests checked in. */
const STAYED_STATUSES = RESERVATION_STATUSES.filter((status) => STAYED.has(status));

/** The first day of the month `offset` months from the one `today` (`YYYY-MM-DD`) falls in. */
const monthStart = (today: string, offset: number) =>
  new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 + offset, 1))
    .toISOString()
    .slice(0, 10);

/** The last 13 months up to and including the one `today` falls in, oldest first (`YYYY-MM`). */
const monthsUpTo = (today: string) =>
  Array.from({ length: MONTHS_SENT }, (_, index) =>
    monthStart(today, index - MONTHS_SENT + 1).slice(0, 7),
  );

/**
 * A nationality as MTO takes it: two letters are an ISO 3166-1 code, any other text a name
 * without one, and none `Unknown`.
 */
const countryOf = (nationality: string) => {
  const text = nationality.trim();

  if (/^[a-z]{2}$/i.test(text)) {
    const code = text.toUpperCase();

    return { code, name: code };
  }

  return { code: '', name: text.slice(0, NAME_MAX).trim() || 'Unknown' };
};

/**
 * Tourists per check-in month and nationality: each reservation checked in or out counts its
 * adults and children, under the primary guest's nationality, else the booker's.
 */
const counted = (tx: Tx, from: string, until: string) => {
  const primary = alias(customers, 'primary_guest');
  const booker = alias(customers, 'booker');
  const month = sql<string>`to_char(${reservations.checkIn}, 'YYYY-MM')`;

  const nationality = sql<string>`coalesce(nullif(trim(${primary.nationality}), ''), nullif(trim(${booker.nationality}), ''), '')`;

  return tx
    .select({
      month,
      nationality,
      tourists: sql`sum(${reservations.adults} + ${reservations.children})`.mapWith(Number),
    })
    .from(reservations)
    .leftJoin(
      reservationGuests,
      and(
        eq(reservationGuests.reservationId, reservations.id),
        eq(reservationGuests.isPrimary, true),
      ),
    )
    .leftJoin(primary, eq(primary.customerId, reservationGuests.customerId))
    .leftJoin(booker, eq(booker.customerId, reservations.customerId))
    .where(
      and(
        inArray(reservations.status, STAYED_STATUSES),
        gte(reservations.checkIn, from),
        lt(reservations.checkIn, until),
      ),
    )
    .groupBy(month, nationality);
};

const byCount = (a: { name: string; count: number }, b: { name: string; count: number }) =>
  b.count - a.count || a.name.localeCompare(b.name);

/** Every month of the last 13 up to `today`, each with its countries; a month with none is empty. */
export const monthlyTourists = async (tx: Tx, today: string): Promise<MonthCounts[]> => {
  const months = monthsUpTo(today);
  const rows = await counted(tx, monthStart(today, 1 - MONTHS_SENT), monthStart(today, 1));

  const tally = new Map(
    months.map((month) => [month, new Map<string, MonthCounts['countries'][number]>()]),
  );

  for (const row of rows) {
    const country = countryOf(row.nationality);
    const key = `${country.code}|${country.name}`;
    const countries = tally.get(row.month);
    const held = countries?.get(key);

    if (held) held.count += row.tourists;
    else countries?.set(key, { ...country, count: row.tourists });
  }

  return months.map((month) => ({
    month,
    countries: [...(tally.get(month)?.values() ?? [])].toSorted(byCount),
  }));
};

/** The months' SHA-256, so a push whose counts did not change is skipped. */
export const statsHash = (months: MonthCounts[]) =>
  createHash('sha256').update(JSON.stringify(months)).digest('hex');
