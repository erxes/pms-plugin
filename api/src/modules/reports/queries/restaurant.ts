import { type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { FOLIO_PAYMENT_METHODS } from '#/db/schema/folios.ts';
import { addDays, daysBetween } from '#/lib/dates.ts';
import { discountSql, subtotalSql } from '#/modules/restaurant/models/model.ts';

/**
 * A property's restaurant checks that ended in a period: `from` up to `end` (exclusive), days in
 * its time zone, at one outlet or all of them.
 */
export interface Window {
  propertyId: string;
  from: string;
  end: string;
  timezone: string;
  outletId?: string;
}

const startOf = (window: Window, day: string) =>
  sql`(${day}::timestamp at time zone ${window.timezone})`;

const outletOf = (window: Window, column: SQL) =>
  window.outletId ? sql`and ${column} = ${window.outletId}` : sql``;

/**
 * The checks closed or voided in the window, each with what its lines add up to before tax
 * (`subtotal`) and what its discount took off (`discount`), worked out as the check screen does. A
 * voided check keeps its lines, so `subtotal - discount` is what the void took back.
 */
export const endedChecks = (window: Window) => sql`
  ended as (
    select pms_checks.*, ${subtotalSql} as subtotal, ${discountSql} as discount
    from pms_checks
    where pms_checks.property_id = ${window.propertyId} and pms_checks.closed_at is not null
      and pms_checks.closed_at >= ${startOf(window, window.from)}
      and pms_checks.closed_at < ${startOf(window, window.end)}
      ${outletOf(window, sql`pms_checks.outlet_id`)}
  )`;

/** Minutes a check stayed open, from opening to closing. */
const TURN = sql`extract(epoch from (closed_at - created_at)) / 60`;

const Totals = z.object({
  sales: z.int(),
  tax: z.int(),
  discounts: z.int(),
  checks: z.int(),
  covers: z.int(),
  /** What the checks that counted their guests sold: the only sales a per-guest spend divides. */
  coveredSales: z.int(),
  voided: z.int(),
  voidedAmount: z.int(),
  toRooms: z.int(),
  /** The average minutes a closed check stayed open, rounded. */
  turnMinutes: z.int(),
});

/** What closed checks sold before tax, their tax and discounts, guests, voids and room charges. */
export const totalsIn = async (tx: Tx, window: Window) => {
  const { rows } = await tx.execute(sql`
    with ${endedChecks(window)}
    select
      coalesce(sum(subtotal - discount) filter (where status = 'closed'), 0)::float8 as sales,
      coalesce((select sum(i.tax_amount) from pms_folio_items i
        where i.voided_at is null and (
          (i.source_type = 'check_line' and split_part(i.source_id, ':part:', 1) in (
            select l.id from pms_check_lines l join ended e on e.id = l.check_id
            where e.status = 'closed'))
          or (i.source_type = 'discount' and split_part(i.source_id, ':part:', 1) in (
            select e.id from ended e where e.status = 'closed')))), 0)::float8 as tax,
      coalesce(sum(discount) filter (where status = 'closed'), 0)::float8 as discounts,
      count(*) filter (where status = 'closed')::int as checks,
      coalesce(sum(covers) filter (where status = 'closed'), 0)::int as covers,
      coalesce(sum(subtotal - discount) filter (where status = 'closed' and covers > 0), 0)::float8
        as "coveredSales",
      count(*) filter (where status = 'voided')::int as voided,
      coalesce(sum(subtotal - discount) filter (where status = 'voided'), 0)::float8
        as "voidedAmount",
      coalesce(sum(subtotal - discount) filter (where status = 'closed' and reservation_id is not null), 0)::float8
        as "toRooms",
      coalesce(round(avg(${TURN}) filter (where status = 'closed')), 0)::int as "turnMinutes"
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
      coalesce(sum(subtotal - discount), 0)::float8 as sales,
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
      coalesce(sum(subtotal - discount), 0)::float8 as sales, count(*)::int as checks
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
    select o.id as "outletId", o.name, coalesce(sum(e.subtotal - e.discount), 0)::float8 as sales,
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
    select closed_by as "memberId", coalesce(sum(subtotal - discount), 0)::float8 as sales,
      count(*)::int as checks
    from ended where status = 'closed' and closed_by is not null
    group by closed_by order by sales desc
  `);

  return z.array(Staff).parse(rows);
};

const Payment = z.object({ method: z.enum(FOLIO_PAYMENT_METHODS), amount: z.int() });

/**
 * How the window's walk-in checks were paid, counted on the day the check closed like every other
 * figure here, so a check billed at night and paid next morning stays with its sales.
 */
export const paymentsIn = async (tx: Tx, window: Window) => {
  const { rows } = await tx.execute(sql`
    with ${endedChecks(window)}
    select p.method, coalesce(sum(p.paid_amount - p.refunded_amount), 0)::float8 as amount
    from pms_folio_payments p
    join ended e on e.folio_id = p.folio_id
    where e.status = 'closed' and e.reservation_id is null and p.status in ('paid', 'refunded')
    group by p.method order by amount desc
  `);

  return z.array(Payment).parse(rows);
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
      r.number as "reservationNumber", (e.subtotal - e.discount)::float8 as amount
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
