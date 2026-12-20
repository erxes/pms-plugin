import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { SYSTEM_SOURCES } from '#/modules/folios/models/model.ts';

/** Reservation `r` had a guest in its room the night of `day`. */
export const stayedOn = (day: string) => sql`
  r.status in ('checked_in', 'checked_out') and r.check_in <= ${day} and r.check_out > ${day}`;

/**
 * The folio lines that charge reservation `r` for the night of `day`: its room-night line, on
 * whichever folio it or a split part of it sits, or a room charge posted by hand on its folio.
 */
export const nightCharges = (day: string) => sql`
  from pms_folio_items i
  join pms_folios f on f.id = i.folio_id
  where i.voided_at is null and f.property_id = r.property_id
    and (
      (i.source_type = ${SYSTEM_SOURCES.roomNight}
        and split_part(i.source_id, ':part:', 1) = r.id || ':' || ${day})
      or (i.kind = 'room' and i.service_date = ${day} and f.reservation_id = r.id)
    )`;

/** What reservation `r`'s rate charges for the night of `day`, with tax unless it is included. */
export const nightRate = (day: string) => sql`(
  select sum((n ->> 'price')::bigint
    + case when (r.price ->> 'taxIncluded')::boolean then 0
      else coalesce((n ->> 'tax')::bigint, 0) end)
  from jsonb_array_elements(r.price -> 'nights') n
  where n ->> 'date' = ${day})`;

const NIGHT_STATUSES = ['posted', 'differs', 'missing'] as const;

const Amount = z.number().int().nullable();

const Row = z.object({
  reservationId: z.string(),
  number: z.string(),
  guest: z.string().nullable(),
  room: z.string().nullable(),
  rate: Amount,
  posted: Amount,
});

/**
 * One occupied room on the night: its guest, what the rate says, what was posted for the night
 * (null: nothing), and whether the two agree.
 */
export const NightPosting = Row.extend({ status: z.enum(NIGHT_STATUSES) });

export type NightPosting = z.infer<typeof NightPosting>;

const statusOf = ({ rate, posted }: z.infer<typeof Row>) =>
  posted === null ? 'missing' : posted === rate ? 'posted' : 'differs';

/** Each room a guest stayed in the night of `day`, with its room charge, by room number. */
export const nightPostings = async (
  tx: Tx,
  { propertyId, day }: { propertyId: string; day: string },
): Promise<NightPosting[]> => {
  const { rows } = await tx.execute(sql`
    select r.id as "reservationId", r.number, nullif(cu.name, '') as guest, rm.number as room,
      ${nightRate(day)}::float8 as rate,
      (select sum(i.amount) ${nightCharges(day)})::float8 as posted
    from pms_reservations r
    left join pms_customers cu on cu.customer_id = r.customer_id
    left join pms_rooms rm on rm.id = r.room_id
    where r.property_id = ${propertyId} and ${stayedOn(day)}
    order by rm.number nulls last, r.number`);

  return z
    .array(Row)
    .parse(rows)
    .map((row) => ({ ...row, status: statusOf(row) }));
};

/** Reservation `reservationId`'s night of `day` has a room charge. */
export const nightCharged = async (tx: Tx, reservationId: string, day: string) => {
  const { rows } = await tx.execute(sql`
    select exists (select 1 ${nightCharges(day)}) as charged
    from pms_reservations r where r.id = ${reservationId}`);

  return z.object({ charged: z.boolean() }).parse(rows[0]).charged;
};
