import { type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import {
  type AuditCheck,
  type DayException,
  type Reconciliation,
  Reconciliation as ReconciliationSchema,
} from '#/db/schema/dayCloses.ts';
import { FOLIO_PAYMENT_METHODS } from '#/db/schema/folios.ts';
import { SYSTEM_SOURCES } from '#/modules/folios/models/model.ts';
import { endOf } from './checks.ts';

interface Scope {
  propertyId: string;
  timezone: string;
  day: string;
}

const Count = z.coerce.number().int();

const Rooms = z.object({ nights: Count, expected: Count, posted: Count });

const Restaurant = z.object({ checks: Count, toRooms: Count, billed: Count, paid: Count });

const Payment = z.object({
  method: z.enum(FOLIO_PAYMENT_METHODS),
  recorded: Count,
  onShifts: Count,
});

const Cash = z.object({ shifts: Count, expected: Count, counted: Count });

const one = async <T extends z.ZodType>(tx: Tx, schema: T, query: SQL) => {
  const { rows } = await tx.execute(query);

  return schema.parse(rows[0]);
};

/**
 * The room nights of the guests in house on the day: what each night's rate says, and the room
 * charges posted for the day.
 */
const roomsOf = (tx: Tx, { propertyId, day }: Scope) =>
  one(
    tx,
    Rooms,
    sql`
      select
        (select count(*) from pms_reservations r
          where r.property_id = ${propertyId} and r.status in ('checked_in', 'checked_out')
            and r.check_in <= ${day} and r.check_out > ${day}) as nights,
        (select coalesce(sum((n ->> 'price')::bigint
            + case when (r.price ->> 'taxIncluded')::boolean then 0
              else coalesce((n ->> 'tax')::bigint, 0) end), 0)
          from pms_reservations r
          cross join lateral jsonb_array_elements(r.price -> 'nights') n
          where r.property_id = ${propertyId} and r.status in ('checked_in', 'checked_out')
            and r.check_in <= ${day} and r.check_out > ${day}
            and n ->> 'date' = ${day}) as expected,
        (select coalesce(sum(i.amount), 0) from pms_folio_items i
          join pms_folios f on f.id = i.folio_id
          where f.property_id = ${propertyId} and i.kind = 'room' and i.service_date = ${day}
            and i.voided_at is null) as posted`,
  );

/**
 * The restaurant checks closed in the day: their charges on guests' folios, their charges on a
 * bill of their own, and what those bills were paid.
 */
const restaurantOf = (tx: Tx, { propertyId, timezone, day }: Scope) =>
  one(
    tx,
    Restaurant,
    sql`
      with closed as (
        select c.id, c.folio_id, c.reservation_id from pms_checks c
        where c.property_id = ${propertyId} and c.status = 'closed'
          and c.closed_at >= (${day}::timestamp at time zone ${timezone})
          and c.closed_at < ${endOf(timezone, day)}
      ),
      posted as (
        select c.id, c.reservation_id, i.amount
        from closed c
        join pms_check_lines l on l.check_id = c.id
        join pms_folio_items i on i.source_type = ${SYSTEM_SOURCES.checkLine}
          and split_part(i.source_id, ':part:', 1) = l.id
        where i.voided_at is null
        union all
        select c.id, c.reservation_id, i.amount
        from closed c
        join pms_folio_items i on i.source_type = ${SYSTEM_SOURCES.discount}
          and split_part(i.source_id, ':part:', 1) = c.id
        where i.voided_at is null
      )
      select
        (select count(*) from closed) as checks,
        (select coalesce(sum(amount), 0) from posted where reservation_id is not null) as "toRooms",
        (select coalesce(sum(amount), 0) from posted where reservation_id is null) as billed,
        (select coalesce(sum(p.paid_amount - p.refunded_amount), 0) from pms_folio_payments p
          where p.status in ('paid', 'refunded') and p.folio_id in (
            select folio_id from closed where reservation_id is null
          )) as paid`,
  );

/** The day's payments per method, and the part taken on a member's cash shift. */
const paymentsOf = async (tx: Tx, { propertyId, timezone, day }: Scope) => {
  const { rows } = await tx.execute(sql`
    select p.method,
      coalesce(sum(p.paid_amount), 0) as recorded,
      coalesce(sum(p.paid_amount) filter (where exists (
        select 1 from pms_drawer_movements m where m.payment_id = p.id and m.kind = 'payment'
      )), 0) as "onShifts"
    from pms_folio_payments p
    join pms_folios f on f.id = p.folio_id
    where f.property_id = ${propertyId} and p.status in ('paid', 'refunded')
      and p.created_at >= (${day}::timestamp at time zone ${timezone})
      and p.created_at < ${endOf(timezone, day)}
    group by p.method
    order by p.method`);

  return z.array(Payment).parse(rows);
};

/** The cash shifts closed in the day: the cash their drawers should hold, and what was counted. */
const cashOf = (tx: Tx, { propertyId, timezone, day }: Scope) =>
  one(
    tx,
    Cash,
    sql`
      select count(*) as shifts,
        coalesce(sum(s.closing_expected), 0) as expected,
        coalesce(sum(s.closing_counted), 0) as counted
      from pms_drawer_shifts s
      where s.property_id = ${propertyId}
        and s.closed_at >= (${day}::timestamp at time zone ${timezone})
        and s.closed_at < ${endOf(timezone, day)}`,
  );

/** The day's money checked against its source: room nights, restaurant checks, payments, cash. */
export const reconcile = async (tx: Tx, scope: Scope): Promise<Reconciliation> =>
  ReconciliationSchema.parse({
    rooms: await roomsOf(tx, scope),
    restaurant: await restaurantOf(tx, scope),
    payments: await paymentsOf(tx, scope),
    cash: await cashOf(tx, scope),
  });

/** The checks that only warn: the close goes on once the member has seen them. */
const WARNINGS = ['pending_payments', 'unsettled_folios', 'receipt_errors'] as const;

const warns = (kind: AuditCheck['kind']): kind is (typeof WARNINGS)[number] =>
  WARNINGS.some((warning) => warning === kind);

/** A difference worth a line: anything but zero. */
const gap = (kind: DayException['kind'], amount: number): DayException[] =>
  amount === 0 ? [] : [{ kind, count: null, amount }];

/**
 * What the member acknowledges before the close: the checks that only warn, and each difference
 * the reconciliation found. Cash taken outside a shift counts only where the property uses them.
 */
export const exceptionsOf = (
  checks: AuditCheck[],
  reconciliation: Reconciliation,
  cashShifts: boolean,
): DayException[] => {
  const warnings = checks.flatMap(({ kind, count }): DayException[] =>
    warns(kind) && count > 0 ? [{ kind, count, amount: null }] : [],
  );

  const { rooms, restaurant, payments, cash } = reconciliation;
  const cashPayments = payments.find((payment) => payment.method === 'cash');

  return [
    ...warnings,
    ...gap('room_revenue', rooms.posted - rooms.expected),
    ...gap('restaurant_unpaid', Math.min(0, restaurant.paid - restaurant.billed)),
    ...gap('cash_count', cash.counted - cash.expected),
    ...(cashShifts && cashPayments
      ? gap('cash_outside_shifts', cashPayments.onShifts - cashPayments.recorded)
      : []),
  ];
};
