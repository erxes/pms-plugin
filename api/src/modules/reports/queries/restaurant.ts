import { type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { FOLIO_PAYMENT_METHODS } from '#/db/schema/folios.ts';
import { addDays, daysBetween } from '#/lib/dates.ts';
import { discountSql, subtotalSql } from '#/modules/restaurant/models/model.ts';

/**
 * A property's restaurant checks that ended in a period: `from` up to `end` (exclusive), days in
 * its time zone, at the outlets named or all of them (null), and on a day still going only up to `until`.
 */
export interface Window {
  propertyId: string;
  from: string;
  end: string;
  timezone: string;
  outletIds: string[] | null;
  until?: Date;
}

const startOf = (window: Window, day: string) =>
  sql`(${day}::timestamp at time zone ${window.timezone})`;

/** Keeps `column` to the window's outlets. */
export const outletOf = (window: Window, column: SQL) =>
  window.outletIds ? sql`and ${column} in ${window.outletIds}` : sql``;

/**
 * The checks closed or voided in the window, in three parts:
 *
 * - `ended_checks`: each check as rung up, its `subtotal` and `discount` worked out as the check
 *   screen does. A voided check posted nothing, so `subtotal - discount` is what its void took back.
 * - `posted`: the folio charges each closed check posted that still stand, its lines (`kind`
 *   `line`) and its discount, with the parts split off onto other folios and without what was
 *   voided since. `sales` is a charge before tax.
 * - `ended`: each check with its posted `sales` and `tax`. Every figure here counts these, so a
 *   charge voided or split after the check closed moves sales, tax and payments together.
 */
export const endedChecks = (window: Window) => sql`
  ended_checks as (
    select pms_checks.*, ${subtotalSql} as subtotal, ${discountSql} as discount
    from pms_checks
    where pms_checks.property_id = ${window.propertyId} and pms_checks.closed_at is not null
      and pms_checks.closed_at >= ${startOf(window, window.from)}
      and pms_checks.closed_at < ${startOf(window, window.end)}
      ${window.until ? sql`and pms_checks.closed_at < ${window.until.toISOString()}::timestamptz` : sql``}
      ${outletOf(window, sql`pms_checks.outlet_id`)}
  ),
  posted as (
    select c.id as check_id, 'line' as kind, l.product_id, l.name, i.folio_id, i.quantity,
      i.amount, i.tax_amount, i.amount - i.tax_amount as sales
    from ended_checks c
    join pms_check_lines l on l.check_id = c.id
    join pms_folio_items i on i.source_type = 'check_line' and i.voided_at is null
      and split_part(i.source_id, ':part:', 1) = l.id
    where c.status = 'closed'
    union all
    select c.id, 'discount', null, null, i.folio_id, i.quantity, i.amount, i.tax_amount,
      i.amount - i.tax_amount
    from ended_checks c
    join pms_folio_items i on i.source_type = 'discount' and i.voided_at is null
      and split_part(i.source_id, ':part:', 1) = c.id
    where c.status = 'closed'
  ),
  ended as (
    select c.*, coalesce(p.sales, 0) as sales, coalesce(p.tax, 0) as tax
    from ended_checks c
    left join (
      select check_id, sum(sales) as sales, sum(tax_amount) as tax from posted group by check_id
    ) p on p.check_id = c.id
  )`;

/** Minutes a check stayed open, from opening to closing. */
const TURN = sql`extract(epoch from (closed_at - created_at)) / 60`;

const Totals = z.object({
  /** Before tax: what the closed checks' folio charges, their discounts taken off, still come to. */
  sales: z.int(),
  tax: z.int(),
  /** The discounts as given on the checks. */
  discounts: z.int(),
  checks: z.int(),
  covers: z.int(),
  /** What the checks that counted their guests sold: the only sales a per-guest spend divides. */
  coveredSales: z.int(),
  voided: z.int(),
  voidedAmount: z.int(),
  toRooms: z.int(),
  /** The average minutes a closed check stayed open at its table, or null when none had a table. */
  turnMinutes: z.int().nullable(),
});

/** What closed checks sold before tax, their tax and discounts, guests, voids and room charges. */
export const totalsIn = async (tx: Tx, window: Window) => {
  const { rows } = await tx.execute(sql`
    with ${endedChecks(window)}
    select
      coalesce(sum(sales) filter (where status = 'closed'), 0)::float8 as sales,
      coalesce(sum(tax) filter (where status = 'closed'), 0)::float8 as tax,
      coalesce(sum(discount) filter (where status = 'closed'), 0)::float8 as discounts,
      count(*) filter (where status = 'closed')::int as checks,
      coalesce(sum(covers) filter (where status = 'closed'), 0)::int as covers,
      coalesce(sum(sales) filter (where status = 'closed' and covers > 0), 0)::float8
        as "coveredSales",
      count(*) filter (where status = 'voided')::int as voided,
      coalesce(sum(subtotal - discount) filter (where status = 'voided'), 0)::float8
        as "voidedAmount",
      coalesce(sum(sales) filter (where status = 'closed' and reservation_id is not null), 0)::float8
        as "toRooms",
      round(avg(${TURN}) filter (where status = 'closed' and table_id is not null))::int as "turnMinutes"
    from ended
  `);

  return Totals.parse(rows[0]);
};

const Day = z.object({ day: z.string(), sales: z.int(), checks: z.int(), covers: z.int() });

/** Each day of the window with what its closed checks sold, a quiet day at 0. */
export const byDayIn = async (tx: Tx, window: Window) => {
  const { rows } = await tx.execute(sql`
    with ${endedChecks(window)}
    select to_char(closed_at at time zone ${window.timezone}, 'YYYY-MM-DD') as day,
      coalesce(sum(sales), 0)::float8 as sales,
      count(*)::int as checks, coalesce(sum(covers), 0)::int as covers
    from ended where status = 'closed' group by 1
  `);

  const days = z.array(Day).parse(rows);

  return Array.from({ length: daysBetween(window.from, window.end) }, (_, at) => {
    const day = addDays(window.from, at);

    return days.find((one) => one.day === day) ?? { day, sales: 0, checks: 0, covers: 0 };
  });
};

const Hour = z.object({ hour: z.int(), sales: z.int(), checks: z.int() });

/** The window's sales by the hour of the day they closed, each of the 24. */
export const byHourIn = async (tx: Tx, window: Window) => {
  const { rows } = await tx.execute(sql`
    with ${endedChecks(window)}
    select extract(hour from closed_at at time zone ${window.timezone})::int as hour,
      coalesce(sum(sales), 0)::float8 as sales, count(*)::int as checks
    from ended where status = 'closed' group by 1
  `);

  const hours = z.array(Hour).parse(rows);

  return Array.from(
    { length: 24 },
    (_, hour) => hours.find((one) => one.hour === hour) ?? { hour, sales: 0, checks: 0 },
  );
};

const Outlet = z.object({
  outletId: z.string(),
  name: z.string(),
  sales: z.int(),
  checks: z.int(),
  covers: z.int(),
});

export const byOutletIn = async (tx: Tx, window: Window) => {
  const { rows } = await tx.execute(sql`
    with ${endedChecks(window)}
    select o.id as "outletId", o.name, coalesce(sum(e.sales), 0)::float8 as sales,
      count(*)::int as checks, coalesce(sum(e.covers), 0)::int as covers
    from ended e join pms_outlets o on o.id = e.outlet_id
    where e.status = 'closed' group by o.id, o.name order by sales desc
  `);

  return z.array(Outlet).parse(rows);
};

const Staff = z.object({ memberId: z.string(), sales: z.int(), checks: z.int() });

/** What each member closed: the one who took the check to a folio. */
export const byStaffIn = async (tx: Tx, window: Window) => {
  const { rows } = await tx.execute(sql`
    with ${endedChecks(window)}
    select closed_by as "memberId", coalesce(sum(sales), 0)::float8 as sales,
      count(*)::int as checks
    from ended where status = 'closed' and closed_by is not null
    group by closed_by order by sales desc
  `);

  return z.array(Staff).parse(rows);
};

const Payment = z.object({
  method: z.enum(FOLIO_PAYMENT_METHODS),
  /** What was taken, less what went back. */
  amount: z.int(),
  refunded: z.int(),
});

/**
 * How the window's walk-in checks were paid, added after `endedChecks`: `walk_in_payments` has
 * the payments of their own folios and of the walk-in folios a part of their charges was split
 * onto, with `taken` (less what went back) and `returned`. A folio that also holds other charges
 * gives the share its checks' charges make of it, so no payment counts twice. The restaurant
 * report and the day close both read a check as paid by this.
 */
const walkInPayments = sql`
  walk_in as (
    select e.folio_id as id from ended e where e.status = 'closed' and e.reservation_id is null
    union
    select p.folio_id from posted p
    join ended e on e.id = p.check_id and e.reservation_id is null
    join pms_folios f on f.id = p.folio_id and f.reservation_id is null
  ),
  shares as (
    select w.id, coalesce(
      (select sum(p.amount) from posted p join ended e on e.id = p.check_id
        where p.folio_id = w.id and e.reservation_id is null)::numeric / nullif(
        (select sum(i.amount) from pms_folio_items i where i.folio_id = w.id and i.voided_at is null),
        0),
      1) as share
    from walk_in w
  ),
  walk_in_payments as (
    select p.method, (p.paid_amount - p.refunded_amount) * s.share as taken,
      p.refunded_amount * s.share as returned
    from pms_folio_payments p
    join shares s on s.id = p.folio_id
    where p.status in ('paid', 'refunded')
  )`;

/**
 * What the window's walk-in checks were paid, by method. A refund comes off the amount and is
 * shown on its own. It counts on the day the check closed like every other figure here, so a
 * check billed at night and paid next morning stays with its sales.
 */
export const paymentsIn = async (tx: Tx, window: Window) => {
  const { rows } = await tx.execute(sql`
    with ${endedChecks(window)}, ${walkInPayments}
    select method, round(sum(taken))::float8 as amount, round(sum(returned))::float8 as refunded
    from walk_in_payments group by method order by amount desc
  `);

  return z.array(Payment).parse(rows);
};

const Settled = z.object({
  checks: z.int(),
  /** With tax, on guests' folios: checks charged to a room, and parts of others moved to one. */
  toRooms: z.int(),
  /** With tax, on walk-in folios. */
  billed: z.int(),
  /** What those walk-in folios took for it. */
  paid: z.int(),
});

/** Whether the window's closed checks are paid: what they came to, with tax, and what was taken. */
export const settledIn = async (tx: Tx, window: Window) => {
  const { rows } = await tx.execute(sql`
    with ${endedChecks(window)}, ${walkInPayments},
    charges as (
      select p.amount, e.reservation_id is not null or f.reservation_id is not null as to_room
      from posted p
      join ended e on e.id = p.check_id
      join pms_folios f on f.id = p.folio_id
    )
    select
      (select count(*) from ended where status = 'closed')::int as checks,
      (select coalesce(sum(amount) filter (where to_room), 0) from charges)::float8 as "toRooms",
      (select coalesce(sum(amount) filter (where not to_room), 0) from charges)::float8 as billed,
      (select coalesce(round(sum(taken)), 0) from walk_in_payments)::float8 as paid
  `);

  return Settled.parse(rows[0]);
};

const RoomCharge = z.object({
  checkId: z.string(),
  number: z.string(),
  closedAt: z.coerce.date(),
  reservationId: z.string(),
  reservationNumber: z.string(),
  amount: z.int(),
});

/** The checks charged to a guest's room, newest first. */
export const roomChargesIn = async (tx: Tx, window: Window) => {
  const { rows } = await tx.execute(sql`
    with ${endedChecks(window)}
    select e.id as "checkId", e.number, e.closed_at as "closedAt", r.id as "reservationId",
      r.number as "reservationNumber", e.sales::float8 as amount
    from ended e join pms_reservations r on r.id = e.reservation_id
    where e.status = 'closed' order by e.closed_at desc
  `);

  return z.array(RoomCharge).parse(rows);
};

export const RestaurantReport = z.object({
  currency: z.string(),
  totals: Totals,
  byDay: z.array(Day),
  byHour: z.array(Hour),
  byOutlet: z.array(Outlet),
  byStaff: z.array(Staff),
  payments: z.array(Payment),
  roomCharges: z.array(RoomCharge),
});
