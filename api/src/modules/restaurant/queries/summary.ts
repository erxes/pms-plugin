import { and, desc, eq, inArray, isNotNull, isNull, type SQL, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { folioPayments } from '#/db/schema/folios.ts';
import { outlets } from '#/db/schema/restaurant.ts';
import { checkLines, checks } from '#/db/schema/checks.ts';
import { addDays } from '#/lib/dates.ts';
import { discountSql, subtotalSql } from '../models/model.ts';

const TOP_ITEMS = 8;

const int = (expr: SQL) => sql<number>`(${expr})::bigint`.mapWith(Number);

const total = sql`(${subtotalSql} - ${discountSql})`;

const closed = sql`${checks.status} = 'closed'`;

export interface Place {
  id: string;
  timezone: string;
  /** The outlets the reader works at, or null for every outlet of the property. */
  outletIds: string[] | null;
}

/** The checks of the outlets the reader works at. */
const atOutlets = (place: Place) =>
  place.outletIds ? inArray(checks.outletId, place.outletIds) : undefined;

/** The property's checks closed or voided on the day, in its time zone. */
const endedOn = (place: Place, day: string) =>
  and(
    eq(checks.propertyId, place.id),
    atOutlets(place),
    isNotNull(checks.closedAt),
    onDay(sql`${checks.closedAt}`, place, day),
  );

const soldOn = (place: Place, day: string) => and(endedOn(place, day), closed);

/** What the day's closed checks sold before tax, their discounts, covers and voids. */
export const totalsOn = async (tx: Tx, place: Place, day: string) => {
  const [totals] = await tx
    .select({
      sales: int(sql`coalesce(sum(${total}) filter (where ${closed}), 0)`),
      discounts: int(sql`coalesce(sum(${discountSql}) filter (where ${closed}), 0)`),
      checks: int(sql`count(*) filter (where ${closed})`),
      covers: int(sql`coalesce(sum(${checks.covers}) filter (where ${closed}), 0)`),
      toRooms: int(
        sql`coalesce(sum(${total}) filter (where ${closed} and ${checks.reservationId} is not null), 0)`,
      ),
      voided: int(sql`count(*) filter (where ${checks.status} = 'voided')`),
    })
    .from(checks)
    .where(endedOn(place, day));

  return totals ?? { sales: 0, discounts: 0, checks: 0, covers: 0, toRooms: 0, voided: 0 };
};

/** The property's checks still open, or only those of them opened before `before`. */
export const stillOpen = (propertyId: string, before?: SQL) =>
  and(
    eq(checks.propertyId, propertyId),
    eq(checks.status, 'open'),
    before && sql`${checks.createdAt} < ${before}`,
  );

/** The checks open at the property now, and what they add up to. */
export const openNow = async (tx: Tx, place: Place) => {
  const [open] = await tx
    .select({ count: int(sql`count(*)`), total: int(sql`coalesce(sum(${total}), 0)`) })
    .from(checks)
    .where(and(stillOpen(place.id), atOutlets(place)));

  return open ?? { count: 0, total: 0 };
};

/**
 * What sold most on the day, by the plate. A line's amount is after its check's discount, in
 * proportion to its share of the check, so the items add up to what the checks sold.
 */
export const topItemsOn = (tx: Tx, place: Place, day: string) => {
  const gross = sql`(${checkLines.quantity} * ${checkLines.unitPrice})`;

  const amount = int(
    sql`round(sum(${gross} - ${gross} * ${discountSql}::numeric / nullif(${subtotalSql}, 0)))`,
  );

  const quantity = int(sql`sum(${checkLines.quantity})`);

  return tx
    .select({ name: sql<string>`max(${checkLines.name})`, quantity, amount })
    .from(checkLines)
    .innerJoin(checks, eq(checks.id, checkLines.checkId))
    .where(soldOn(place, day))
    .groupBy(checkLines.productId)
    .orderBy(desc(quantity), desc(amount))
    .limit(TOP_ITEMS);
};

export const byOutletOn = (tx: Tx, place: Place, day: string) => {
  const sales = int(sql`coalesce(sum(${total}), 0)`);

  return tx
    .select({ outletId: outlets.id, name: outlets.name, sales, checks: int(sql`count(*)`) })
    .from(checks)
    .innerJoin(outlets, eq(outlets.id, checks.outletId))
    .where(soldOn(place, day))
    .groupBy(outlets.id, outlets.name)
    .orderBy(desc(sales));
};

/** The day's sales by the hour they closed, each of the 24. */
export const byHourOn = async (tx: Tx, place: Place, day: string) => {
  const hour = sql`extract(hour from ${checks.closedAt} at time zone ${place.timezone})`;

  const hours = await tx
    .select({ hour: int(hour), sales: int(sql`coalesce(sum(${total}), 0)`) })
    .from(checks)
    .where(soldOn(place, day))
    .groupBy(sql`1`);

  return Array.from({ length: 24 }, (_, at) => ({
    hour: at,
    sales: hours.find((one) => one.hour === at)?.sales ?? 0,
  }));
};

/** The day, in the property's time zone, as SQL bounds on `at`. */
const onDay = (at: SQL, place: Place, day: string) =>
  and(
    sql`${at} >= (${day}::timestamp at time zone ${place.timezone})`,
    sql`${at} < (${addDays(day, 1)}::timestamp at time zone ${place.timezone})`,
  );

/**
 * What was paid at the tills on the day, by how: cash, card, transfer and the rest. A payment counts
 * on the day it was taken, not the day its check closed, so a check billed one night and paid the
 * next morning is in the next day's takings.
 */
export const byMethodOn = (tx: Tx, place: Place, day: string) => {
  const amount = int(
    sql`coalesce(sum(${folioPayments.paidAmount} - ${folioPayments.refundedAmount}), 0)`,
  );

  const checkFolios = tx
    .select({ folioId: checks.folioId })
    .from(checks)
    .where(
      and(
        eq(checks.propertyId, place.id),
        atOutlets(place),
        isNull(checks.reservationId),
        isNotNull(checks.folioId),
      ),
    );

  return tx
    .select({ method: folioPayments.method, amount })
    .from(folioPayments)
    .where(
      and(
        eq(folioPayments.status, 'paid'),
        onDay(sql`${folioPayments.createdAt}`, place, day),
        inArray(folioPayments.folioId, checkFolios),
      ),
    )
    .groupBy(folioPayments.method)
    .orderBy(desc(amount));
};
