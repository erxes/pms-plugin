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
}

/** The property's checks closed or voided on the day, in its time zone. */
const endedOn = (place: Place, day: string) =>
  and(
    eq(checks.propertyId, place.id),
    isNotNull(checks.closedAt),
    sql`${checks.closedAt} >= (${day}::timestamp at time zone ${place.timezone})`,
    sql`${checks.closedAt} < (${addDays(day, 1)}::timestamp at time zone ${place.timezone})`,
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

/** The checks open at the property now, and what they add up to. */
export const openNow = async (tx: Tx, place: Place) => {
  const [open] = await tx
    .select({ count: int(sql`count(*)`), total: int(sql`coalesce(sum(${total}), 0)`) })
    .from(checks)
    .where(and(eq(checks.propertyId, place.id), eq(checks.status, 'open')));

  return open ?? { count: 0, total: 0 };
};

/** What sold most on the day, by the plate. */
export const topItemsOn = (tx: Tx, place: Place, day: string) => {
  const amount = int(sql`sum(${checkLines.quantity} * ${checkLines.unitPrice})`);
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

/** What the day's paid checks took, by how they were paid: cash, card, transfer and the rest. */
export const byMethodOn = (tx: Tx, place: Place, day: string) => {
  const amount = int(
    sql`coalesce(sum(${folioPayments.paidAmount} - ${folioPayments.refundedAmount}), 0)`,
  );

  const paidChecks = tx
    .select({ folioId: checks.folioId })
    .from(checks)
    .where(and(soldOn(place, day), isNull(checks.reservationId), isNotNull(checks.folioId)));

  return tx
    .select({ method: folioPayments.method, amount })
    .from(folioPayments)
    .where(and(eq(folioPayments.status, 'paid'), inArray(folioPayments.folioId, paidChecks)))
    .groupBy(folioPayments.method)
    .orderBy(desc(amount));
};
