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
import { addDays } from '#/lib/dates.ts';
import { settledIn } from '#/modules/reports/queries/restaurant.ts';
import { nightRate, stayedOn } from '../queries/nights.ts';
import { endOf } from './checks.ts';

interface Scope {
  propertyId: string;
  timezone: string;
  day: string;
}

const Count = z.coerce.number().int();

const Rooms = z.object({ nights: Count, expected: Count, posted: Count });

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
      select count(*) as nights, coalesce(sum(${nightRate(day)}), 0) as expected,
        (select coalesce(sum(i.amount), 0) from pms_folio_items i
          join pms_folios f on f.id = i.folio_id
          where f.property_id = ${propertyId} and i.kind = 'room' and i.service_date = ${day}
            and i.voided_at is null) as posted
      from pms_reservations r
      where r.property_id = ${propertyId} and ${stayedOn(day)}`,
  );

/** The restaurant checks closed in the day, and whether they are paid, as the report counts them. */
const restaurantOf = (tx: Tx, { propertyId, timezone, day }: Scope) =>
  settledIn(tx, { propertyId, timezone, from: day, end: addDays(day, 1), outletIds: null });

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
const WARNINGS = ['pending_payments', 'unsettled_folios', 'receipt_errors', 'open_checks'] as const;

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
