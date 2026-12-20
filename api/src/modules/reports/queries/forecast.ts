import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { figuresOf, nightsOf, type Period, roomNightsOf, soldNightsOf } from './daily.ts';

export const RoomTypeFigures = z.object({
  roomTypeId: z.string(),
  name: z.string(),
  rooms: z.int(),
  outOfOrder: z.int(),
  available: z.int(),
  sold: z.int(),
  overstays: z.int(),
  roomRevenue: z.number(),
  occupancy: z.number().nullable(),
  adr: z.number().nullable(),
});

/** Room nights, sold nights and room revenue of each room type over `period`. */
export const roomTypesOf = async (tx: Tx, period: Period) => {
  const { rows } = await tx.execute<{
    room_type_id: string;
    name: string;
    rooms: number;
    out_of_order: number;
    sold: number;
    overstays: number;
    room_revenue: number;
  }>(sql`
    with nights as (${nightsOf(period)}),
    stock as (
      select room_type_id, count(*)::int as rooms,
        (count(*) filter (where out_of_order))::int as out_of_order
      from (${roomNightsOf(period.propertyId)}) r
      group by room_type_id
    ),
    sold as (
      select room_type_id, count(*)::int as sold,
        (count(*) filter (where overstay))::int as overstays,
        coalesce(round(sum(revenue)), 0)::float8 as room_revenue
      from (${soldNightsOf(period.propertyId)}) s
      group by room_type_id
    )
    select t.id as room_type_id, t.name, coalesce(k.rooms, 0) as rooms,
      coalesce(k.out_of_order, 0) as out_of_order, coalesce(s.sold, 0) as sold,
      coalesce(s.overstays, 0) as overstays, coalesce(s.room_revenue, 0)::float8 as room_revenue
    from pms_room_types t
    left join stock k on k.room_type_id = t.id
    left join sold s on s.room_type_id = t.id
    where t.property_id = ${period.propertyId} and (k.rooms > 0 or s.sold > 0)
    order by t.name
  `);

  return rows.map((row) => {
    const figures = {
      rooms: row.rooms,
      outOfOrder: row.out_of_order,
      sold: row.sold,
      overstays: row.overstays,
      roomRevenue: row.room_revenue,
    };

    const { available, occupancy, adr } = figuresOf(figures, period.base);

    return { roomTypeId: row.room_type_id, name: row.name, ...figures, available, occupancy, adr };
  });
};

export const Pace = z.object({
  day: z.string(),
  /**
   * Room nights on pending reservations not yet confirmed, a draft or one whose hold has not run
   * out. They are not sold, so occupancy leaves them out.
   */
  tentative: z.int(),
  /** Room nights booked in the last 7 days and still held. */
  pickedUp: z.int(),
  /** Room nights cancelled in the last 7 days. */
  cancelled: z.int(),
  /** Room nights on the books for the same night a year earlier, as they stood a year ago. */
  lastYear: z.int(),
});

/**
 * Each night's tentative room nights, its pickup over the last 7 days and its pace against the
 * same night a year earlier.
 * A reservation was on the books a year ago when it was made by then and not yet cancelled.
 */
export const paceOf = async (tx: Tx, period: Pick<Period, 'propertyId' | 'from' | 'to'>) => {
  const { rows } = await tx.execute<z.infer<typeof Pace>>(sql`
    with nights as (${nightsOf(period)})
    select to_char(n.night, 'YYYY-MM-DD') as day,
      (select count(*) from pms_reservations s
        where s.property_id = ${period.propertyId}
          and s.check_in <= n.night and n.night < s.check_out
          and s.status = 'pending' and (s.held_until is null or s.held_until > now()))::int
        as tentative,
      (select count(*) from pms_reservations s
        where s.property_id = ${period.propertyId}
          and s.check_in <= n.night and n.night < s.check_out
          and s.status in ('confirmed', 'checked_in', 'checked_out')
          and s.created_at >= now() - interval '7 days')::int as "pickedUp",
      (select count(*) from pms_reservations s
        where s.property_id = ${period.propertyId}
          and s.check_in <= n.night and n.night < s.check_out
          and s.status = 'cancelled' and s.cancelled_at >= now() - interval '7 days')::int
        as cancelled,
      (select count(*) from pms_reservations s
        where s.property_id = ${period.propertyId}
          and s.check_in <= (n.night - interval '1 year')::date
          and (n.night - interval '1 year')::date < s.check_out
          and s.status <> 'pending'
          and s.created_at <= now() - interval '1 year'
          and (s.cancelled_at is null or s.cancelled_at > now() - interval '1 year'))::int
        as "lastYear"
    from nights n
    order by n.night
  `);

  return rows;
};
