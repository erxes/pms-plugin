import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { SYSTEM_SOURCES } from '#/modules/folios/models/model.ts';
import { soldNightsOf } from '#/modules/reports/queries/daily.ts';

/** Reservation `r` had a guest in its room the night of `day`. */
export const stayedOn = (day: string) => sql`
  r.status in ('checked_in', 'checked_out') and r.check_in <= ${day} and r.check_out > ${day}`;

/**
 * The room charges for the night of `day` at the property, one row per folio line with the
 * reservation it charges: a room-night line names its reservation, on whichever folio it or a split
 * part of it sits; a room charge posted by hand charges the reservation of its folio. Read in one
 * pass over the day's lines, so a check over every guest in house does not rescan them per guest.
 */
export const nightCharges = ({ propertyId, day }: { propertyId: string; day: string }) => sql`(
  select case when i.source_type = ${SYSTEM_SOURCES.roomNight}
      then split_part(i.source_id, ':', 1) else f.reservation_id end as reservation_id,
    i.amount
  from pms_folio_items i
  join pms_folios f on f.id = i.folio_id
  where f.property_id = ${propertyId} and i.kind = 'room' and i.service_date = ${day}
    and i.voided_at is null)`;

/** What reservation `r`'s rate charges for the night of `day`, with tax unless it is included. */
export const nightRate = (day: string) => sql`(
  select sum((n ->> 'price')::bigint
    + case when (r.price ->> 'taxIncluded')::boolean then 0
      else coalesce((n ->> 'tax')::bigint, 0) end)
  from jsonb_array_elements(r.price -> 'nights') n
  where n ->> 'date' = ${day})`;

const NIGHT_STATUSES = ['posted', 'differs', 'missing', 'overstay'] as const;

const Amount = z.number().int().nullable();

const Posting = z.object({
  reservationId: z.string(),
  number: z.string(),
  guest: z.string().nullable(),
  room: z.string().nullable(),
  rate: Amount,
  posted: Amount,
});

const Row = Posting.extend({ overstay: z.boolean() });

/**
 * One occupied room on the night: its guest, what the rate says, what was posted for the night
 * (null: nothing), and whether the two agree. A night stayed past check-out is an overstay: it
 * has no rate until the desk extends the stay.
 */
export const NightPosting = Posting.extend({ status: z.enum(NIGHT_STATUSES) });

export type NightPosting = z.infer<typeof NightPosting>;

const statusOf = ({ rate, posted, overstay }: z.infer<typeof Row>) => {
  if (overstay) return 'overstay';

  return posted === null ? 'missing' : posted === rate ? 'posted' : 'differs';
};

/**
 * Each room a guest stayed in the night of `day`, with its room charge, by room number: the
 * nights the reports count as sold, overstays among them, of the guests who came.
 */
export const nightPostings = async (
  tx: Tx,
  { propertyId, day }: { propertyId: string; day: string },
): Promise<NightPosting[]> => {
  const { rows } = await tx.execute(sql`
    with nights as (select ${day}::date as night)
    select r.id as "reservationId", r.number, nullif(cu.name, '') as guest, rm.number as room,
      ${nightRate(day)}::float8 as rate, c.posted::float8 as posted, s.overstay
    from (${soldNightsOf(propertyId)}) s
    join pms_reservations r on r.id = s.reservation_id
    left join pms_customers cu on cu.customer_id = r.customer_id
    left join pms_rooms rm on rm.id = r.room_id
    left join (
      select reservation_id, sum(amount) as posted
      from ${nightCharges({ propertyId, day })} n group by reservation_id
    ) c on c.reservation_id = r.id
    where r.status in ('checked_in', 'checked_out')
    order by rm.number nulls last, r.number`);

  return z
    .array(Row)
    .parse(rows)
    .map(({ overstay, ...row }) => ({ ...row, status: statusOf({ ...row, overstay }) }));
};

/** Reservation `reservationId`'s night of `day` has a room charge. */
export const nightCharged = async (
  tx: Tx,
  { propertyId, reservationId, day }: { propertyId: string; reservationId: string; day: string },
) => {
  const { rows } = await tx.execute(sql`
    select exists (
      select 1 from ${nightCharges({ propertyId, day })} n where n.reservation_id = ${reservationId}
    ) as charged`);

  return z.object({ charged: z.boolean() }).parse(rows[0]).charged;
};
