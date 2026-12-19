import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNull,
  lt,
  ne,
  notInArray,
  or,
  type SQLWrapper,
  sql,
} from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { roomBlocks, rooms } from '#/db/schema/property.ts';
import { reservations } from '#/db/schema/reservations.ts';
import type {
  BusyRoom,
  Night,
  NightsQuery,
  RoomsQuery,
  RoomWanted,
} from '../types/availability.ts';

const keepsRoom = () =>
  or(
    inArray(reservations.status, ['confirmed', 'checked_in']),
    and(eq(reservations.status, 'pending'), gt(reservations.heldUntil, sql`now()`)),
  );

export const nightsOfProperty = async (tx: Tx, query: NightsQuery): Promise<Night[]> => {
  const onlyTypes = query.roomTypeIds?.length ? sql`and t.id in ${query.roomTypeIds}` : sql``;

  const { rows } = await tx.execute<{
    room_type_id: string;
    night: string;
    total: number;
    blocked: number;
    sold: number;
    held: number;
  }>(sql`
    with nights as (
      select d::date as night
      from generate_series(${query.from}::date, ${query.to}::date - 1, interval '1 day') d
    ),
    stock as (
      select r.room_type_id, n.night, count(*)::int as total,
        (count(*) filter (where exists (
          select 1 from pms_room_blocks b
          where b.room_id = r.id and b.released_at is null and b.from_date <= n.night
            and (b.to_date is null or n.night < b.to_date)
        )))::int as blocked
      from pms_rooms r cross join nights n
      where r.property_id = ${query.propertyId} and r.sellable
      group by r.room_type_id, n.night
    ),
    sold as (
      select coalesce(rm.room_type_id, s.room_type_id) as room_type_id, n.night,
        count(*)::int as sold
      from pms_reservations s
      join pms_properties p on p.id = s.property_id
      -- A guest still in house after their check-out day keeps the room tonight too.
      join nights n on s.check_in <= n.night and n.night < case
        when s.status = 'checked_in' and s.check_out < (now() at time zone p.timezone)::date
          then (now() at time zone p.timezone)::date + 1
        else s.check_out end
      left join pms_rooms rm on rm.id = s.room_id
      where s.property_id = ${query.propertyId}
        and (s.status in ('confirmed', 'checked_in')
          or (s.status = 'pending' and s.held_until > now()))
        and s.id is distinct from ${query.exceptReservationId ?? null}::text
      group by 1, 2
    ),
    held as (
      select h.room_type_id, n.night, count(*)::int as held
      from pms_holds h
      join nights n on h.check_in <= n.night and n.night < h.check_out
      where h.property_id = ${query.propertyId} and h.status = 'active' and h.expires_at > now()
        and h.id is distinct from ${query.exceptHoldId ?? null}::text
      group by 1, 2
    )
    select t.id as room_type_id, to_char(n.night, 'YYYY-MM-DD') as night,
      coalesce(k.total, 0) as total, coalesce(k.blocked, 0) as blocked,
      coalesce(s.sold, 0) as sold, coalesce(h.held, 0) as held
    from pms_room_types t cross join nights n
    left join stock k on k.room_type_id = t.id and k.night = n.night
    left join sold s on s.room_type_id = t.id and s.night = n.night
    left join held h on h.room_type_id = t.id and h.night = n.night
    where t.property_id = ${query.propertyId} ${onlyTypes}
    order by t.id, n.night
  `);

  return rows.map((row) => ({
    roomTypeId: row.room_type_id,
    night: row.night,
    total: row.total,
    blocked: row.blocked,
    sold: row.sold,
    held: row.held,
    available: row.total - row.blocked - row.sold - row.held,
  }));
};

/**
 * Milliseconds until the next hold on these nights stops keeping rooms, by the database's
 * clock, or null when none will. A screen refetches then to show the rooms free.
 */
export const nextHoldChange = async (
  tx: Tx,
  range: Pick<NightsQuery, 'propertyId' | 'from' | 'to'>,
) => {
  const { rows } = await tx.execute<{ ms: number | null }>(sql`
    select (extract(epoch from least(
      (select min(held_until) from pms_reservations
        where property_id = ${range.propertyId} and status = 'pending' and held_until > now()
          and check_in < ${range.to} and check_out > ${range.from}),
      (select min(expires_at) from pms_holds
        where property_id = ${range.propertyId} and status = 'active' and expires_at > now()
          and check_in < ${range.to} and check_out > ${range.from})
    ) - now()) * 1000)::float8 as ms
  `);

  return wholeMs(rows[0]?.ms ?? null);
};

const wholeMs = (ms: number | null) => (ms === null ? null : Math.ceil(ms));

/**
 * Milliseconds until the next hold on a room these nights stops keeping it, by the database's
 * clock, or null. Counts only what `busyRooms` would list, so a room picker refetches only when
 * its choices change.
 */
export const nextRoomHoldChange = async (tx: Tx, query: RoomsQuery) => {
  const [row] = await tx
    .select({
      ms: sql<
        number | null
      >`(extract(epoch from min(${reservations.heldUntil}) - now()) * 1000)::float8`,
    })
    .from(reservations)
    .innerJoin(rooms, eq(rooms.id, reservations.roomId))
    .where(
      and(
        eq(reservations.propertyId, query.propertyId),
        eq(reservations.status, 'pending'),
        gt(reservations.heldUntil, sql`now()`),
        lt(reservations.checkIn, query.to),
        gt(reservations.checkOut, query.from),
        query.roomTypeId ? eq(rooms.roomTypeId, query.roomTypeId) : undefined,
        query.except.length ? notInArray(reservations.id, query.except) : undefined,
      ),
    );

  return wholeMs(row?.ms ?? null);
};

export const lastCheckOut = async (tx: Tx, propertyId: string) => {
  const { rows } = await tx.execute<{ last: string | null }>(sql`
    select to_char(max(check_out), 'YYYY-MM-DD') as last from (
      select check_out from pms_reservations where property_id = ${propertyId}
      union all
      select check_out from pms_holds where property_id = ${propertyId}
    ) booked
  `);

  return rows[0]?.last ?? null;
};

const TODAY_THERE = sql`(select (now() at time zone p.timezone)::date from pms_properties p where p.id = ${reservations.propertyId})`;

/**
 * The day a reservation gives its room back: its check-out, or tomorrow for a guest still in
 * house after it. An overstay is not billed until the desk extends it, but the room is never
 * sold under the guest.
 */
export const heldUntilDay = sql<string>`case
  when ${reservations.status} = 'checked_in' and ${reservations.checkOut} < ${TODAY_THERE}
    then ${TODAY_THERE} + 1
  else ${reservations.checkOut} end`;

type RoomNights = Omit<RoomWanted, 'room'> & { room: { id: string | SQLWrapper } };

export const reservationsInRoom = (tx: Tx, wanted: RoomNights) =>
  tx
    .select({ id: reservations.id, number: reservations.number })
    .from(reservations)
    .where(
      and(
        eq(reservations.roomId, wanted.room.id),
        lt(reservations.checkIn, wanted.checkOut),
        or(
          and(gt(heldUntilDay, wanted.checkIn), keepsRoom()),
          // The exclusion constraint uses the booked dates even when a guest arrives late.
          wanted.originalCheckIn
            ? and(
                gt(reservations.checkOut, wanted.originalCheckIn),
                inArray(reservations.status, ['confirmed', 'checked_in']),
              )
            : undefined,
        ),
        wanted.exceptReservationId ? ne(reservations.id, wanted.exceptReservationId) : undefined,
      ),
    );

export const blocksInRoom = (tx: Tx, wanted: RoomNights) =>
  tx
    .select({ fromDate: roomBlocks.fromDate })
    .from(roomBlocks)
    .where(
      and(
        eq(roomBlocks.roomId, wanted.room.id),
        isNull(roomBlocks.releasedAt),
        lt(roomBlocks.fromDate, wanted.checkOut),
        or(isNull(roomBlocks.toDate), gt(roomBlocks.toDate, wanted.checkIn)),
      ),
    );

/**
 * Every sellable room of a property with the nights it is busy in a range, by the rules
 * `assertRoomFree` refuses with: a booking keeping its room for `[checkIn, heldUntilDay)` and a
 * block for `[fromDate, toDate)`. Forms filter one answer per row instead of asking per row.
 */
export const busyRooms = async (tx: Tx, query: RoomsQuery): Promise<BusyRoom[]> => {
  const listed = await tx
    .select({ id: rooms.id, number: rooms.number, roomTypeId: rooms.roomTypeId })
    .from(rooms)
    .where(
      and(
        eq(rooms.propertyId, query.propertyId),
        eq(rooms.sellable, true),
        isNull(rooms.archivedAt),
        query.roomTypeId ? eq(rooms.roomTypeId, query.roomTypeId) : undefined,
      ),
    )
    .orderBy(asc(rooms.number));

  const ids = listed.map((room) => room.id);

  if (!ids.length) return [];

  const booked = await tx
    .select({
      roomId: reservations.roomId,
      from: reservations.checkIn,
      to: sql<string>`to_char(${heldUntilDay}, 'YYYY-MM-DD')`,
      reservationId: reservations.id,
      number: reservations.number,
    })
    .from(reservations)
    .where(
      and(
        inArray(reservations.roomId, ids),
        lt(reservations.checkIn, query.to),
        gt(heldUntilDay, query.from),
        keepsRoom(),
        query.except.length ? notInArray(reservations.id, query.except) : undefined,
      ),
    )
    .orderBy(asc(reservations.checkIn));

  const blocked = await tx
    .select({ roomId: roomBlocks.roomId, from: roomBlocks.fromDate, to: roomBlocks.toDate })
    .from(roomBlocks)
    .where(
      and(
        inArray(roomBlocks.roomId, ids),
        isNull(roomBlocks.releasedAt),
        lt(roomBlocks.fromDate, query.to),
        or(isNull(roomBlocks.toDate), gt(roomBlocks.toDate, query.from)),
      ),
    )
    .orderBy(asc(roomBlocks.fromDate));

  return listed.map((room) => ({
    ...room,
    busy: [
      ...booked
        .filter((stay) => stay.roomId === room.id)
        .map(({ from, to, reservationId, number }) => ({ from, to, reservationId, number })),
      ...blocked
        .filter((block) => block.roomId === room.id)
        .map(({ from, to }) => ({ from, to, reservationId: null, number: null })),
    ],
  }));
};
