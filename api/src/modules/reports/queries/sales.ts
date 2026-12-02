import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { FOLIO_PAYMENT_METHODS } from '#/db/schema/folios.ts';
import { SYSTEM_SOURCES } from '#/modules/folios/models/model.ts';
import { bookedBy, type Period } from './daily.ts';

type Window = Pick<Period, 'propertyId' | 'from' | 'to'>;

const SOLD = sql`('confirmed', 'checked_in', 'checked_out')`;

export const Stays = z.object({
  /** Sold reservations arriving in the period. */
  arrivals: z.int(),
  /** Their nights, all of them, even past the period's end. */
  nights: z.int(),
  /** Average length of stay: nights ÷ arrivals. */
  averageNights: z.number().nullable(),
  /** Guests arriving in the period who had stayed or booked before it. */
  returning: z.int(),
  /** Guests arriving in the period for the first time. */
  new: z.int(),
  /** Arrivals with no guest record. */
  walkIns: z.int(),
});

/** The arrivals of a period: how long they stay and whether their guests came before. */
export const staysOf = async (tx: Tx, window: Window) => {
  const { rows } = await tx.execute<z.infer<typeof Stays>>(sql`
    with arrived as (
      select s.customer_id, s.check_out - s.check_in as nights, exists (
        select 1 from pms_reservations e
        where e.customer_id = s.customer_id and e.property_id = s.property_id
          and e.status in ${SOLD} and e.check_in < ${window.from}::date
      ) as came_before
      from pms_reservations s
      where s.property_id = ${window.propertyId} and s.status in ${SOLD}
        and s.check_in >= ${window.from}::date and s.check_in < ${window.to}::date
    )
    select count(*)::int as arrivals, coalesce(sum(nights), 0)::int as nights,
      round(avg(nights), 1)::float8 as "averageNights",
      (count(distinct customer_id) filter (where came_before))::int as returning,
      (count(distinct customer_id) filter (where not came_before))::int as new,
      (count(*) filter (where customer_id is null))::int as "walkIns"
    from arrived
  `);

  return (
    rows[0] ?? { arrivals: 0, nights: 0, averageNights: null, returning: 0, new: 0, walkIns: 0 }
  );
};

const SOURCES = ['rooms', 'restaurant', 'services', 'fees', 'discounts', 'other'] as const;

export const Source = z.object({ source: z.enum(SOURCES), amount: z.number() });

/**
 * Charges posted for the period's service dates, by where they came from. The item's source
 * tells restaurant checks and service orders apart; both have the kind `service`.
 */
/**
 * Charges over the period by where they came from. With a booker, only the folios of that
 * booker's reservations; a folio with no reservation counts as an individual's.
 */
export const sourcesOf = async (tx: Tx, window: Window & Pick<Period, 'booker'>) => {
  const booker = bookedBy(window.booker ?? 'all', sql`r.company_id`);

  const { rows } = await tx.execute<{ source: string; amount: number }>(sql`
    select case
        when i.source_type = ${SYSTEM_SOURCES.checkLine} then 'restaurant'
        when i.source_type = ${SYSTEM_SOURCES.serviceOrder} then 'services'
        when i.kind = 'room' then 'rooms'
        when i.kind = 'fee' then 'fees'
        when i.kind = 'discount' then 'discounts'
        else 'other'
      end as source,
      coalesce(sum(i.amount), 0)::float8 as amount
    from pms_folio_items i
    join pms_folios f on f.id = i.folio_id
    left join pms_reservations r on r.id = f.reservation_id
    where f.property_id = ${window.propertyId} and i.voided_at is null
      and ${booker ?? sql`true`}
      and i.service_date >= ${window.from}::date and i.service_date < ${window.to}::date
    group by 1
  `);

  const amounts = new Map(rows.map((row) => [row.source, row.amount]));

  return SOURCES.map((source) => ({ source, amount: amounts.get(source) ?? 0 })).filter(
    (row) => row.amount !== 0,
  );
};

export const Payment = z.object({
  method: z.enum(FOLIO_PAYMENT_METHODS),
  payments: z.int(),
  /** Paid less refunded, in minor units. */
  amount: z.number(),
});

/** Money taken in the period by method: paid payments recorded in it, less what was refunded. */
export const paymentsOf = async (tx: Tx, window: Window, timezone: string) => {
  const startOf = (day: string) => sql`(${day}::timestamp at time zone ${timezone})`;

  const { rows } = await tx.execute<{ method: string; payments: number; amount: number }>(sql`
    select p.method, count(*)::int as payments,
      coalesce(sum(p.paid_amount - p.refunded_amount), 0)::float8 as amount
    from pms_folio_payments p
    join pms_folios f on f.id = p.folio_id
    where f.property_id = ${window.propertyId} and p.status in ('paid', 'refunded')
      and p.created_at >= ${startOf(window.from)} and p.created_at < ${startOf(window.to)}
    group by p.method
    order by amount desc
  `);

  return z.array(Payment).parse(rows);
};
