import { type SQLWrapper, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { reservations, stays } from '#/db/schema/reservations.ts';
import { properties, type OCCUPANCY_BASES } from '#/db/schema/property.ts';
import { addDays, daysBetween } from '#/lib/dates.ts';
import { fail } from '#/lib/errors.ts';
import { heldUntil } from '#/modules/inventory/queries/availability.ts';

/**
 * Room nights over a day or a period. `available` is the occupancy base's denominator:
 * `rooms` less `outOfOrder` when the base is sellable, else `rooms`. `sold` counts every
 * occupied room night; `overstays` are the ones a guest stayed past the check-out date, which
 * have no rate, so ADR leaves them out. A ratio is null when its denominator is zero, so
 * "nothing to sell" never reads as 0%.
 */
export const Day = z.object({
  day: z.string(),
  rooms: z.int(),
  outOfOrder: z.int(),
  available: z.int(),
  sold: z.int(),
  overstays: z.int(),
  roomRevenue: z.number(),
  occupancy: z.number().nullable(),
  adr: z.number().nullable(),
  revPar: z.number().nullable(),
});

export type Day = z.infer<typeof Day>;

/** Who booked: a company (the reservation names one), an individual (it names none), or both. */
export const BOOKERS = ['all', 'company', 'individual'] as const;

type Booker = (typeof BOOKERS)[number];

/** The condition on a reservation's company column that keeps `booker`'s reservations. */
export const bookedBy = (booker: Booker, companyId: SQLWrapper) =>
  booker === 'all'
    ? undefined
    : sql`${companyId} is ${booker === 'company' ? sql`not null` : sql`null`}`;

export interface Period {
  propertyId: string;
  from: string;
  to: string;
  base: (typeof OCCUPANCY_BASES)[number];
  booker?: Booker;
}

const MAX_DAYS = 366;

/** The day after `to`: a report covers YYYY-MM-DD from..to, both days included, 1 to 366 days. */
export const periodEnd = (from: string, to: string) => {
  const end = addDays(to, 1);
  const length = daysBetween(from, end);

  if (length < 1 || length > MAX_DAYS)
    throw fail('TOO_MANY_DAYS', `A report covers 1 to ${MAX_DAYS} days`, { max: MAX_DAYS });

  return end;
};

const ratio = (part: number, whole: number) => (whole > 0 ? part / whole : null);

const rounded = (value: number | null, places = 0) =>
  value === null ? null : Math.round(value * 10 ** places) / 10 ** places;

/**
 * Occupancy in percent, ADR and RevPAR of rooms to sell, rooms sold and their revenue; each is
 * null when there is nothing to divide by. Occupancy counts every occupied night; ADR divides by
 * the nights sold at a rate, without the overstays.
 */
export const ratesOf = ({
  available,
  sold,
  overstays,
  roomRevenue,
}: Pick<Day, 'available' | 'sold' | 'overstays' | 'roomRevenue'>) => {
  const occupancy = ratio(sold, available);

  return {
    occupancy: rounded(occupancy === null ? null : occupancy * 100, 1),
    adr: rounded(ratio(roomRevenue, sold - overstays)),
    revPar: rounded(ratio(roomRevenue, available)),
  };
};

export const figuresOf = (
  day: Pick<Day, 'rooms' | 'outOfOrder' | 'sold' | 'overstays' | 'roomRevenue'>,
  base: Period['base'],
) => {
  const available = base === 'sellable' ? day.rooms - day.outOfOrder : day.rooms;

  return { available, ...ratesOf({ available, ...day }) };
};

/** One row per night of `period`: from..to with `to` excluded. */
export const nightsOf = (period: Pick<Period, 'from' | 'to'>) => sql`
  select d::date as night
  from generate_series(${period.from}::date, ${period.to}::date - 1, interval '1 day') d
`;

/**
 * One row per sellable room and night (the `nights` CTE), marking the nights it is out of
 * order. Callers group it by night or by room type.
 */
export const roomNightsOf = (propertyId: string) => sql`
  select n.night, r.room_type_id, exists (
    select 1 from pms_room_blocks b
    where b.room_id = r.id and b.kind = 'out_of_order' and b.from_date <= n.night
      and (b.to_date is null or n.night < b.to_date)
  ) as out_of_order
  from pms_rooms r cross join nights n
  where r.property_id = ${propertyId} and r.sellable
`;

/**
 * The day a reservation stopped occupying its room: `heldUntil`, which runs through tonight
 * for a guest still in house after the check-out day, or the day a guest who left late checked
 * out. Its nights from the check-out day on are overstays.
 */
const occupiedUntil = sql`case
  when ${reservations.status} = 'checked_out' then greatest(
    ${reservations.checkOut},
    (${stays.checkedOutAt} at time zone ${properties.timezone})::date)
  else ${heldUntil(sql`(now() at time zone ${properties.timezone})::date`)} end`;

/**
 * One row per sold reservation and night (the `nights` CTE): the night's stored price less
 * its share of the reservation's discount, and whether the guest stayed it past check-out.
 * An overstay night has no price until the desk extends the stay.
 */
export const soldNightsOf = (propertyId: string, booker: Booker = 'all') => sql`
  select n.night, ${reservations.id} as reservation_id, ${reservations.roomTypeId} as room_type_id,
    n.night >= ${reservations.checkOut} as overstay,
    priced.price * (1 - coalesce(
      (${reservations.price}->>'discount')::numeric
        / nullif((${reservations.price}->>'roomTotal')::numeric, 0), 0)) as revenue
  from ${reservations}
  join ${properties} on ${properties.id} = ${reservations.propertyId}
  left join ${stays} on ${stays.reservationId} = ${reservations.id}
  join nights n on ${reservations.checkIn} <= n.night and n.night < ${occupiedUntil}
  left join lateral (
    select (e->>'price')::bigint as price
    from jsonb_array_elements(${reservations.price}->'nights') e
    where e->>'date' = to_char(n.night, 'YYYY-MM-DD')
  ) priced on true
  where ${reservations.propertyId} = ${propertyId}
    and ${reservations.status} in ('confirmed', 'checked_in', 'checked_out')
    and ${bookedBy(booker, reservations.companyId) ?? sql`true`}
`;

export const dailyOf = async (tx: Tx, period: Period): Promise<Day[]> => {
  const { rows } = await tx.execute<{
    day: string;
    rooms: number;
    out_of_order: number;
    sold: number;
    overstays: number;
    room_revenue: number;
  }>(sql`
    with nights as (${nightsOf(period)}),
    stock as (
      select night, count(*)::int as rooms, (count(*) filter (where out_of_order))::int as out_of_order
      from (${roomNightsOf(period.propertyId)}) r
      group by night
    ),
    sold as (
      select night, count(*)::int as sold, (count(*) filter (where overstay))::int as overstays,
        coalesce(round(sum(revenue)), 0)::float8 as room_revenue
      from (${soldNightsOf(period.propertyId, period.booker)}) s
      group by night
    )
    select to_char(n.night, 'YYYY-MM-DD') as day, coalesce(k.rooms, 0) as rooms,
      coalesce(k.out_of_order, 0) as out_of_order, coalesce(s.sold, 0) as sold,
      coalesce(s.overstays, 0) as overstays, coalesce(s.room_revenue, 0)::float8 as room_revenue
    from nights n
    left join stock k on k.night = n.night
    left join sold s on s.night = n.night
    order by n.night
  `);

  return rows.map((row) => {
    const day = {
      day: row.day,
      rooms: row.rooms,
      outOfOrder: row.out_of_order,
      sold: row.sold,
      overstays: row.overstays,
      roomRevenue: row.room_revenue,
    };

    return { ...day, ...figuresOf(day, period.base) };
  });
};

/** A period's figures: its nights' room nights and revenue added up, then the ratios. */
export const totalOf = (days: Day[], base: Period['base']) => {
  const sums = days.reduce(
    (sum, day) => ({
      rooms: sum.rooms + day.rooms,
      outOfOrder: sum.outOfOrder + day.outOfOrder,
      sold: sum.sold + day.sold,
      overstays: sum.overstays + day.overstays,
      roomRevenue: sum.roomRevenue + day.roomRevenue,
    }),
    { rooms: 0, outOfOrder: 0, sold: 0, overstays: 0, roomRevenue: 0 },
  );

  return { ...sums, ...figuresOf(sums, base) };
};

export const Outstanding = z.object({
  folios: z.int(),
  balance: z.number(),
  creditFolios: z.int(),
  credit: z.number(),
});

const NOTHING_OPEN = { folios: 0, balance: 0, creditFolios: 0, credit: 0 };

/**
 * What open folios still owe (`balance`) and what the hotel owes back on folios paid or
 * discounted past their charges (`credit`). The two are kept apart, so neither hides the other.
 */
export const outstandingOf = async (tx: Tx, propertyId: string) => {
  const { rows } = await tx.execute<z.infer<typeof Outstanding>>(sql`
    select (count(*) filter (where b.balance > 0))::int as folios,
      coalesce(sum(b.balance) filter (where b.balance > 0), 0)::float8 as balance,
      (count(*) filter (where b.balance < 0))::int as "creditFolios",
      coalesce(-sum(b.balance) filter (where b.balance < 0), 0)::float8 as credit
    from (
      select f.id,
        coalesce((select sum(i.amount) from pms_folio_items i
          where i.folio_id = f.id and i.voided_at is null), 0)
        - coalesce((select sum(p.paid_amount - p.refunded_amount) from pms_folio_payments p
          where p.folio_id = f.id), 0) as balance
      from pms_folios f
      where f.property_id = ${propertyId} and f.status = 'open'
    ) b
  `);

  return rows[0] ?? NOTHING_OPEN;
};
