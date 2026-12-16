import { sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { addDays } from '#/lib/dates.ts';
import { inOrder } from '#/lib/sequence.ts';

/** Records a check names, at most this many per check; its count says how many there are. */
const MOST_ITEMS = 50;

const CHECK_KINDS = [
  'open_shifts',
  'pending_arrivals',
  'pending_departures',
  'pending_payments',
  'unsettled_folios',
  'receipt_errors',
] as const;

/** Only an open shift stops the night audit: its cash is not counted yet. */
const BLOCKING: readonly CheckKind[] = ['open_shifts'];

type CheckKind = (typeof CHECK_KINDS)[number];

const CheckItem = z.object({
  record: z.enum(['shift', 'reservation', 'folio']),
  id: z.string(),
  label: z.string(),
});

export const AuditCheck = z.object({
  kind: z.enum(CHECK_KINDS),
  /** It stops the night audit until it is cleared; the others only warn. */
  blocks: z.boolean(),
  count: z.int(),
  items: z.array(CheckItem),
});

export type AuditCheck = z.infer<typeof AuditCheck>;

type Row = z.infer<typeof CheckItem> & { total: number };

interface Scope {
  propertyId: string;
  timezone: string;
  day: string;
}

/** Each check's query: the records it names, newest last, with the full count on every row. */
const QUERIES: Record<CheckKind, (scope: Scope, end: SQL) => SQL> = {
  open_shifts: ({ propertyId }, end) => sql`
    select 'shift' as record, s.id, d.name as label, count(*) over ()::int as total
    from pms_drawer_shifts s
    join pms_cash_drawers d on d.id = s.drawer_id
    where s.property_id = ${propertyId} and s.closed_at is null and s.opened_at < ${end}
    order by s.opened_at`,
  pending_arrivals: ({ propertyId, day }) => sql`
    select 'reservation' as record, id, number as label, count(*) over ()::int as total
    from pms_reservations
    where property_id = ${propertyId} and status = 'confirmed' and check_in <= ${day}
      and archived_at is null
    order by check_in, number`,
  pending_departures: ({ propertyId, day }) => sql`
    select 'reservation' as record, id, number as label, count(*) over ()::int as total
    from pms_reservations
    where property_id = ${propertyId} and status = 'checked_in' and check_out <= ${day}
    order by check_out, number`,
  pending_payments: ({ propertyId }, end) => sql`
    select 'folio' as record, f.id, f.number as label, count(*) over ()::int as total
    from pms_folio_payments p
    join pms_folios f on f.id = p.folio_id
    where f.property_id = ${propertyId} and p.status = 'pending' and p.created_at < ${end}
    order by p.created_at`,
  unsettled_folios: ({ propertyId, day }) => sql`
    select 'folio' as record, f.id, f.number as label, count(*) over ()::int as total
    from pms_folios f
    join lateral (
      select max(r.check_out) as check_out
      from pms_reservations r
      where r.property_id = f.property_id
        and (r.id = f.reservation_id or (f.reservation_id is null and r.group_id = f.group_id))
      having bool_and(r.status in ('checked_out', 'no_show', 'cancelled'))
    ) r on true
    where f.property_id = ${propertyId} and f.status = 'open'
      and r.check_out <= ${day}
      and coalesce((select sum(i.amount) from pms_folio_items i
          where i.folio_id = f.id and i.voided_at is null), 0)
        <> coalesce((select sum(p.paid_amount - p.refunded_amount) from pms_folio_payments p
          where p.folio_id = f.id), 0)
    order by r.check_out, f.number`,
  receipt_errors: ({ propertyId }, end) => sql`
    select 'folio' as record, f.id, f.number as label, count(*) over ()::int as total
    from pms_folio_payments p
    join pms_folios f on f.id = p.folio_id
    where f.property_id = ${propertyId} and p.receipt_error is not null
      and p.receipt_invoice_id is null and p.created_at < ${end}
    order by p.created_at`,
};

/**
 * What stands open at the end of a property's day, for the night audit: cash shifts still open,
 * guests due in or out who were not, payments not settled, folios left with a balance after the
 * guest went, and payments whose eBarimt receipt failed.
 */
export const checksOf = async (tx: Tx, scope: Scope): Promise<AuditCheck[]> => {
  const end = sql`(${addDays(scope.day, 1)}::timestamp at time zone ${scope.timezone})`;
  const checks: AuditCheck[] = [];

  await inOrder(CHECK_KINDS, async (kind) => {
    const { rows } = await tx.execute<Row>(sql`${QUERIES[kind](scope, end)} limit ${MOST_ITEMS}`);

    checks.push({
      kind,
      blocks: BLOCKING.includes(kind),
      count: rows[0]?.total ?? 0,
      items: rows.map(({ record, id, label }) => ({ record, id, label })),
    });
  });

  return checks;
};
