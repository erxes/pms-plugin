import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import type { Period } from './daily.ts';

export const StaffRow = z.object({
  memberId: z.string(),
  checkIns: z.int(),
  checkOuts: z.int(),
  payments: z.int(),
  /** Paid less refunded, in minor units. */
  taken: z.number(),
  cleaned: z.int(),
  repaired: z.int(),
});

/**
 * What each member did in the period, from the rows that record who acted: stays they checked
 * in and out, payments they took, and the cleaning and repairs assigned to them they finished.
 */
export const staffOf = async (
  tx: Tx,
  window: Pick<Period, 'propertyId' | 'from' | 'to'>,
  timezone: string,
) => {
  const from = sql`(${window.from}::timestamp at time zone ${timezone})`;
  const to = sql`(${window.to}::timestamp at time zone ${timezone})`;
  const { propertyId } = window;

  const { rows } = await tx.execute<z.infer<typeof StaffRow>>(sql`
    with acts as (
      select checked_in_by as member_id, 1 as check_ins, 0 as check_outs, 0 as payments,
        0::bigint as taken, 0 as cleaned, 0 as repaired
      from pms_stays
      where property_id = ${propertyId} and checked_in_at >= ${from} and checked_in_at < ${to}
      union all
      select checked_out_by, 0, 1, 0, 0, 0, 0
      from pms_stays
      where property_id = ${propertyId} and checked_out_by is not null
        and checked_out_at >= ${from} and checked_out_at < ${to}
      union all
      select p.created_by, 0, 0, 1, p.paid_amount - p.refunded_amount, 0, 0
      from pms_folio_payments p
      join pms_folios f on f.id = p.folio_id
      where f.property_id = ${propertyId} and p.status in ('paid', 'refunded')
        and p.created_at >= ${from} and p.created_at < ${to}
      union all
      select assignee_id, 0, 0, 0, 0, 1, 0
      from pms_housekeeping_tasks
      where property_id = ${propertyId} and assignee_id is not null
        and completed_at >= ${from} and completed_at < ${to}
      union all
      select assignee_id, 0, 0, 0, 0, 0, 1
      from pms_maintenance_orders
      where property_id = ${propertyId} and assignee_id is not null
        and completed_at >= ${from} and completed_at < ${to}
    )
    select member_id as "memberId", sum(check_ins)::int as "checkIns",
      sum(check_outs)::int as "checkOuts", sum(payments)::int as payments,
      sum(taken)::float8 as taken, sum(cleaned)::int as cleaned, sum(repaired)::int as repaired
    from acts
    group by member_id
    order by sum(check_ins + check_outs + payments + cleaned + repaired) desc, member_id
  `);

  return rows;
};
