import { sql, type SQL } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { checks as restaurantChecks } from '#/db/schema/checks.ts';
import { type AuditCheck, CHECK_KINDS, type CheckItem } from '#/db/schema/dayCloses.ts';
import { addDays } from '#/lib/dates.ts';
import { inOrder } from '#/lib/sequence.ts';
import { stillOpen } from '#/modules/restaurant/queries/summary.ts';
import { nightCharges, stayedOn } from '../queries/nights.ts';

/** Records a check names, at most this many per check or page; its count says how many there are. */
const MOST_ITEMS = 50;

export type CheckKind = (typeof CHECK_KINDS)[number];

type Row = CheckItem & { total: number };

export interface Scope {
  propertyId: string;
  timezone: string;
  day: string;
  /** The close marks guests who never came as no-shows, so a pending arrival does not stop it. */
  autoNoShow: boolean;
}

/**
 * What stops the close: cash not counted, guests due out or in who were not, and a stayed night
 * with no room charge. The rest, restaurant checks left open among them, are exceptions the member
 * acknowledges.
 */
const blocks = (kind: CheckKind, scope: Scope) => {
  switch (kind) {
    case 'open_shifts':
    case 'pending_departures':
    case 'missing_postings':
      return true;
    case 'pending_arrivals':
      return !scope.autoNoShow;
    case 'pending_payments':
    case 'unsettled_folios':
    case 'receipt_errors':
    case 'open_checks':
      return false;
  }
};

/** A reservation as a check names it: its number, its guest and its room. */
const reservationRow = sql`
  select 'reservation' as record, r.id, r.number as label,
    nullif(cu.name, '') as guest, rm.number as room, null as since,
    r.check_in::text as "checkIn", r.check_out::text as "checkOut",
    count(*) over ()::int as total
  from pms_reservations r
  left join pms_customers cu on cu.customer_id = r.customer_id
  left join pms_rooms rm on rm.id = r.room_id`;

/** A folio as a check names it: its number and whom it is for. */
const folioRow = sql`
  select 'folio' as record, f.id, f.number as label,
    nullif(f.name, '') as guest, rm.number as room, null as since,
    fr.check_in::text as "checkIn", fr.check_out::text as "checkOut",
    count(*) over ()::int as total`;

const folioRoom = sql`
  left join pms_reservations fr on fr.id = f.reservation_id
  left join pms_rooms rm on rm.id = fr.room_id`;

/** Each check's query: the records it names, oldest first, with the full count on every row. */
const QUERIES: Record<CheckKind, (scope: Scope, end: SQL) => SQL> = {
  open_shifts: ({ propertyId }, end) => sql`
    select 'shift' as record, s.id, d.name as label, null as guest, null as room,
      null as since, null as "checkIn", null as "checkOut", count(*) over ()::int as total
    from pms_drawer_shifts s
    join pms_cash_drawers d on d.id = s.drawer_id
    where s.property_id = ${propertyId} and s.closed_at is null and s.opened_at < ${end}
    order by s.opened_at`,
  pending_departures: ({ propertyId, day }) => sql`
    ${reservationRow}
    where r.property_id = ${propertyId} and r.status = 'checked_in' and r.check_out <= ${day}
    order by r.check_out, r.number`,
  pending_arrivals: ({ propertyId, day }) => sql`
    ${reservationRow}
    where r.property_id = ${propertyId} and r.status = 'confirmed' and r.check_in <= ${day}
      and r.archived_at is null
    order by r.check_in, r.number`,
  missing_postings: ({ propertyId, day }) => sql`
    ${reservationRow}
    where r.property_id = ${propertyId} and ${stayedOn(day)}
      and not exists (
        select 1 from ${nightCharges({ propertyId, day })} n where n.reservation_id = r.id
      )
    order by r.number`,
  pending_payments: ({ propertyId }, end) => sql`
    ${folioRow}
    from pms_folio_payments p
    join pms_folios f on f.id = p.folio_id
    ${folioRoom}
    where f.property_id = ${propertyId} and p.status = 'pending' and p.created_at < ${end}
    order by p.created_at`,
  unsettled_folios: ({ propertyId, day }) => sql`
    ${folioRow}
    from pms_folios f
    join lateral (
      select max(r.check_out) as check_out
      from pms_reservations r
      where r.property_id = f.property_id
        and (r.id = f.reservation_id or (f.reservation_id is null and r.group_id = f.group_id))
      having bool_and(r.status in ('checked_out', 'no_show', 'cancelled'))
    ) r on true
    ${folioRoom}
    where f.property_id = ${propertyId} and f.status = 'open'
      and r.check_out <= ${day}
      and coalesce((select sum(i.amount) from pms_folio_items i
          where i.folio_id = f.id and i.voided_at is null), 0)
        <> coalesce((select sum(p.paid_amount - p.refunded_amount) from pms_folio_payments p
          where p.folio_id = f.id), 0)
    order by r.check_out, f.number`,
  receipt_errors: ({ propertyId }, end) => sql`
    ${folioRow}
    from pms_folio_payments p
    join pms_folios f on f.id = p.folio_id
    ${folioRoom}
    where f.property_id = ${propertyId} and p.receipt_error is not null
      and p.receipt_invoice_id is null and p.created_at < ${end}
    order by p.created_at`,
  open_checks: ({ propertyId }, end) => sql`
    select 'check' as record, ${restaurantChecks.id}, ${restaurantChecks.number} as label,
      nullif(cu.name, '') as guest, rm.number as room,
      to_char(${restaurantChecks.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
        as since,
      r.check_in::text as "checkIn", r.check_out::text as "checkOut",
      count(*) over ()::int as total
    from ${restaurantChecks}
    left join pms_reservations r on r.id = ${restaurantChecks.reservationId}
    left join pms_customers cu on cu.customer_id = r.customer_id
    left join pms_rooms rm on rm.id = r.room_id
    where ${stillOpen(propertyId, end)}
    order by ${restaurantChecks.createdAt}`,
};

/** The instant a property's day ends: the start of the next day in its time zone. */
export const endOf = (timezone: string, day: string) =>
  sql`(${addDays(day, 1)}::timestamp at time zone ${timezone})`;

/** One page of a check's records, from `offset`, with the count of them all. */
const pageOf = async (tx: Tx, scope: Scope, kind: CheckKind, offset: number) => {
  const end = endOf(scope.timezone, scope.day);

  const { rows } = await tx.execute<Row>(
    sql`${QUERIES[kind](scope, end)} limit ${MOST_ITEMS} offset ${offset}`,
  );

  return {
    count: rows[0]?.total ?? 0,
    items: rows.map(({ total: _total, ...item }): CheckItem => item),
  };
};

/**
 * What stands open at the end of a property's day, for the night audit: cash shifts still open,
 * guests due out or in who were not, nights stayed with no room charge, payments not settled,
 * folios left with a balance after the guest went, payments whose eBarimt receipt failed and
 * restaurant checks still open. Each names its first records; `checkItemsOf` pages the rest.
 */
export const checksOf = async (tx: Tx, scope: Scope): Promise<AuditCheck[]> => {
  const checks: AuditCheck[] = [];

  await inOrder(CHECK_KINDS, async (kind) => {
    const { count, items } = await pageOf(tx, scope, kind, 0);

    checks.push({ kind, blocks: blocks(kind, scope), count, items });
  });

  return checks;
};

/**
 * A page of one check's records, from where the last page ended. The cursor is the offset as
 * text: the records of a check are ordered on different columns, and a list refetched after a fix
 * starts again from its first page.
 */
export const checkItemsOf = async (
  tx: Tx,
  scope: Scope,
  kind: CheckKind,
  cursor: string | undefined,
) => {
  const offset = cursor ? Number(cursor) : 0;
  const { count, items } = await pageOf(tx, scope, kind, offset);
  const next = offset + items.length;

  return { items, nextCursor: next < count ? String(next) : null };
};

/** Every reservation that stayed the night with no room charge posted for it. */
export const missingNights = async (tx: Tx, scope: Scope) => {
  const end = endOf(scope.timezone, scope.day);
  const { rows } = await tx.execute<Row>(QUERIES.missing_postings(scope, end));

  return rows.map(({ id }) => id);
};

/** The checks that stop the close: blocking, with something to clear. */
export const failing = (checks: AuditCheck[]) =>
  checks.filter((check) => check.blocks && check.count > 0);
