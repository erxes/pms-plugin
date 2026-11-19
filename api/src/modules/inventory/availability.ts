import { and, asc, eq, getTableColumns, gt, inArray, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { roomBlocks, roomTypes } from '#/db/schema/property.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { fail, found } from '#/errors.ts';

const { orgId, syncedAt, ...typeColumns } = getTableColumns(roomTypes);

export type RoomTypeRow = Omit<typeof roomTypes.$inferSelect, 'orgId' | 'syncedAt'>;

export const roomTypeColumns = typeColumns;

export const lockRoomTypes = async (tx: Tx, ids: (string | null | undefined)[]) => {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];

  if (!wanted.length) return [];

  return tx
    .select(typeColumns)
    .from(roomTypes)
    .where(inArray(roomTypes.id, wanted))
    .orderBy(asc(roomTypes.id))
    .for('update');
};

export const lockRoomType = async (tx: Tx, id: string) =>
  found((await lockRoomTypes(tx, [id]))[0], 'room_type');

const keepsRoom = () =>
  or(
    inArray(reservations.status, ['confirmed', 'checked_in']),
    and(eq(reservations.status, 'pending'), gt(reservations.heldUntil, sql`now()`)),
  );

export interface NightsQuery {
  propertyId: string;
  from: string;
  to: string;
  roomTypeIds?: string[];
  exceptReservationId?: string | null;
  exceptHoldId?: string | null;
}

export interface Night {
  roomTypeId: string;
  night: string;
  total: number;
  blocked: number;
  sold: number;
  held: number;
  available: number;
}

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

export interface RoomTypeWanted {
  propertyId: string;
  roomType: Pick<RoomTypeRow, 'id' | 'name'>;
  checkIn: string;
  checkOut: string;
  exceptReservationId?: string | null;
  exceptHoldId?: string | null;
}

const onNights = (nights: string[]) =>
  `${nights[0]}${nights.length > 1 ? ` and ${nights.length - 1} more nights` : ''}`;

export const assertAvailable = async (tx: Tx, wanted: RoomTypeWanted) => {
  const nights = await nightsOfProperty(tx, {
    propertyId: wanted.propertyId,
    from: wanted.checkIn,
    to: wanted.checkOut,
    roomTypeIds: [wanted.roomType.id],
    exceptReservationId: wanted.exceptReservationId,
    exceptHoldId: wanted.exceptHoldId,
  });

  const full = nights.filter((night) => night.available < 1).map((night) => night.night);

  if (full.length) {
    throw fail('NO_AVAILABILITY', `No ${wanted.roomType.name} room is free on ${onNights(full)}`, {
      nights: full,
    });
  }
};

export interface RoomsLeft {
  propertyId: string;
  roomType: Pick<RoomTypeRow, 'id' | 'name'>;
  from: string;
  to: string | null;
}

const lastCheckOut = async (tx: Tx, propertyId: string) => {
  const { rows } = await tx.execute<{ last: string | null }>(sql`
    select to_char(max(check_out), 'YYYY-MM-DD') as last from (
      select check_out from pms_reservations where property_id = ${propertyId}
      union all
      select check_out from pms_holds where property_id = ${propertyId}
    ) booked
  `);

  return rows[0]?.last ?? null;
};

export const assertNotOversold = async (tx: Tx, left: RoomsLeft) => {
  const last = await lastCheckOut(tx, left.propertyId);
  const to = left.to === null || (last !== null && last < left.to) ? last : left.to;

  if (to === null || to <= left.from) return;

  const nights = await nightsOfProperty(tx, {
    propertyId: left.propertyId,
    from: left.from,
    to,
    roomTypeIds: [left.roomType.id],
  });

  const short = nights.filter((night) => night.available < 0).map((night) => night.night);

  if (short.length) {
    throw fail(
      'NO_AVAILABILITY',
      `Bookings need every ${left.roomType.name} room on ${onNights(short)}`,
      { nights: short },
    );
  }
};

export interface RoomWanted {
  room: { id: string; number: string; sellable: boolean };
  checkIn: string;
  checkOut: string;
  exceptReservationId?: string | null;
}

const TODAY_THERE = sql`(select (now() at time zone p.timezone)::date from pms_properties p where p.id = ${reservations.propertyId})`;

/**
 * The day a reservation gives its room back: its check-out, or tomorrow for a guest still in
 * house after it. An overstay is not billed until the desk extends it, but the room is never
 * sold under the guest.
 */
const heldUntilDay = sql<string>`case
  when ${reservations.status} = 'checked_in' and ${reservations.checkOut} < ${TODAY_THERE}
    then ${TODAY_THERE} + 1
  else ${reservations.checkOut} end`;

export const reservationsInRoom = (tx: Tx, wanted: RoomWanted) =>
  tx
    .select({ id: reservations.id, number: reservations.number })
    .from(reservations)
    .where(
      and(
        eq(reservations.roomId, wanted.room.id),
        lt(reservations.checkIn, wanted.checkOut),
        gt(heldUntilDay, wanted.checkIn),
        keepsRoom(),
        wanted.exceptReservationId ? ne(reservations.id, wanted.exceptReservationId) : undefined,
      ),
    );

export const assertRoomFree = async (tx: Tx, wanted: RoomWanted) => {
  const { room } = wanted;

  if (!room.sellable) throw fail('ROOM_BLOCKED', `Room ${room.number} is not sold`);

  const [taken] = await reservationsInRoom(tx, wanted);

  if (taken) {
    throw fail('ROOM_TAKEN', `Room ${room.number} is taken by ${taken.number} on those nights`, {
      reservationId: taken.id,
      number: taken.number,
    });
  }

  const [block] = await tx
    .select({ kind: roomBlocks.kind, fromDate: roomBlocks.fromDate })
    .from(roomBlocks)
    .where(
      and(
        eq(roomBlocks.roomId, room.id),
        isNull(roomBlocks.releasedAt),
        lt(roomBlocks.fromDate, wanted.checkOut),
        or(isNull(roomBlocks.toDate), gt(roomBlocks.toDate, wanted.checkIn)),
      ),
    );

  if (block) {
    throw fail('ROOM_BLOCKED', `Room ${room.number} is out of order from ${block.fromDate}`);
  }
};
