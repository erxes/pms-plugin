import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { DISCOUNT_KINDS } from '#/db/schema/checks.ts';
import { endedChecks, type Window } from './restaurant.ts';

export const Item = z.object({
  productId: z.string(),
  name: z.string(),
  quantity: z.int(),
  /** What the lines' folio charges came to after their check's discount, spread by their share. */
  amount: z.int(),
});

const ItemRow = Item.extend({ amount: z.number(), total: z.number() });

/**
 * Rounds each amount, then gives what the rounding gained or lost to the largest, so the items
 * add up to the window's sales.
 */
const roundedTo = (rows: z.infer<typeof ItemRow>[]) => {
  const items = rows.map(({ productId, name, quantity, amount }) => ({
    productId,
    name,
    quantity,
    amount: Math.round(amount),
  }));

  const [largest] = items;

  if (largest && rows[0]) {
    largest.amount += Math.round(rows[0].total) - items.reduce((sum, row) => sum + row.amount, 0);
  }

  return items.toSorted((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
};

/**
 * What the closed checks sold, by product, the best seller first: their line charges that still
 * stand, with the check's discount spread over them by their share. A check whose lines come to
 * nothing gives them no discount.
 */
export const itemsIn = async (tx: Tx, window: Window) => {
  const { rows } = await tx.execute(sql`
    with ${endedChecks(window)},
    per_check as (
      select check_id, sum(sales) as lines from posted where kind = 'line' group by check_id
    )
    select p.product_id as "productId", max(p.name) as name, round(sum(p.quantity))::int as quantity,
      sum(p.sales + coalesce((e.sales - c.lines) * p.sales / nullif(c.lines, 0), 0))::float8 as amount,
      (select coalesce(sum(sales), 0) from ended where status = 'closed')::float8 as total
    from posted p
    join ended e on e.id = p.check_id
    join per_check c on c.check_id = p.check_id
    where p.kind = 'line'
    group by p.product_id order by amount desc, name
  `);

  return roundedTo(z.array(ItemRow).parse(rows));
};

export const VoidedCheck = z.object({
  checkId: z.string(),
  number: z.string(),
  outletName: z.string(),
  closedAt: z.coerce.date(),
  memberId: z.string().nullable(),
  reason: z.string(),
  amount: z.int(),
});

export const Discount = z.object({
  checkId: z.string(),
  number: z.string(),
  outletName: z.string(),
  kind: z.enum(DISCOUNT_KINDS),
  value: z.int(),
  amount: z.int(),
  reason: z.string(),
  memberId: z.string().nullable(),
  at: z.coerce.date().nullable(),
});

export const RemovedLine = z.object({
  checkId: z.string(),
  number: z.string(),
  name: z.string(),
  quantity: z.int(),
  amount: z.int(),
  /** Whether the kitchen had it when it came off. */
  sent: z.boolean(),
  memberId: z.string(),
  at: z.coerce.date(),
  reason: z.string(),
});

/** The checks voided in the window, newest first, with who voided each, why and what it held. */
export const voidedChecksIn = async (tx: Tx, window: Window) => {
  const { rows } = await tx.execute(sql`
    with ${endedChecks(window)}
    select e.id as "checkId", e.number, o.name as "outletName", e.closed_at as "closedAt",
      e.closed_by as "memberId", e.void_reason as reason, (e.subtotal - e.discount)::float8 as amount
    from ended e join pms_outlets o on o.id = e.outlet_id
    where e.status = 'voided' order by e.closed_at desc
  `);

  return z.array(VoidedCheck).parse(rows);
};

/** The closed checks given a discount, the largest first, with who gave it. */
export const discountsIn = async (tx: Tx, window: Window) => {
  const { rows } = await tx.execute(sql`
    with ${endedChecks(window)}
    select e.id as "checkId", e.number, o.name as "outletName", e.discount_kind as kind,
      e.discount_value as value, e.discount::float8 as amount, e.discount_reason as reason,
      e.discounted_by as "memberId", e.discounted_at as at
    from ended e join pms_outlets o on o.id = e.outlet_id
    where e.status = 'closed' and e.discount > 0 order by e.discount desc, e.closed_at desc
  `);

  return z.array(Discount).parse(rows);
};

/** The lines taken off a check in the window, newest first, whether the check closed or not. */
export const removedLinesIn = async (tx: Tx, window: Window) => {
  const start = sql`(${window.from}::timestamp at time zone ${window.timezone})`;
  const end = sql`(${window.end}::timestamp at time zone ${window.timezone})`;
  const outlet = window.outletId ? sql`and c.outlet_id = ${window.outletId}` : sql``;

  const { rows } = await tx.execute(sql`
    select r.check_id as "checkId", c.number, r.name, r.quantity,
      (r.quantity * r.unit_price)::float8 as amount, r.sent_at is not null as sent,
      r.removed_by as "memberId", r.removed_at as at, r.reason
    from pms_check_line_removals r join pms_checks c on c.id = r.check_id
    where r.property_id = ${window.propertyId}
      and r.removed_at >= ${start} and r.removed_at < ${end} ${outlet}
    order by r.removed_at desc
  `);

  return z.array(RemovedLine).parse(rows);
};

export const TableRow = z.object({
  tableId: z.string(),
  name: z.string(),
  outletName: z.string(),
  seats: z.int(),
  checks: z.int(),
  covers: z.int(),
  turnMinutes: z.int(),
  sales: z.int(),
});

/**
 * Every table in use, and one switched off since that had checks in the window, with what its
 * closed checks did there, the busiest first.
 */
export const tablesIn = async (tx: Tx, window: Window) => {
  const outlet = window.outletId ? sql`and o.id = ${window.outletId}` : sql``;

  const { rows } = await tx.execute(sql`
    with ${endedChecks(window)}
    select t.id as "tableId", t.name, o.name as "outletName", t.seats,
      count(e.id)::int as checks, coalesce(sum(e.covers), 0)::int as covers,
      coalesce(round(avg(extract(epoch from (e.closed_at - e.created_at)) / 60)), 0)::int as "turnMinutes",
      coalesce(sum(e.sales), 0)::float8 as sales
    from pms_outlet_tables t
    join pms_outlets o on o.id = t.outlet_id
    left join ended e on e.table_id = t.id and e.status = 'closed'
    where o.property_id = ${window.propertyId} ${outlet}
    group by t.id, t.name, o.name, t.seats, t.active
    having t.active or count(e.id) > 0
    order by sales desc, o.name, t.name
  `);

  return z.array(TableRow).parse(rows);
};
