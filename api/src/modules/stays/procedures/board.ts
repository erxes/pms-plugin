import { and, asc, eq, inArray, isNull, lt, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { folios } from '#/db/schema/folios.ts';
import { rooms } from '#/db/schema/property.ts';
import { reservations, stays } from '#/db/schema/reservations.ts';
import { Id } from '#/lib/validation.ts';
import { Totals, totalsOf } from '#/modules/folios/services/balances.ts';
import { loadProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import {
  ReservationListed,
  type ReservationRow,
  selectListed,
} from '#/modules/reservations/models/model.ts';
import { Room, stateOn } from '#/modules/rooms/services/status.ts';
import { reservationsWithOpenOrders } from '#/modules/services/models/model.ts';
import { NoteMark, noteMarksOf } from '#/modules/notes/services/marks.ts';
import { reads } from '#/orpc.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { Narrow, narrowed } from '#/modules/listFilter.ts';
import { RESERVATION_FILTER, RESERVATION_SEARCH } from '#/modules/reservations/queries/filter.ts';

const BoardReservation = ReservationListed.extend({
  roomState: Room.shape.state.nullable(),
  balance: Totals.shape.balance.nullable(),
  /** Whether the booking or its group has notes, and whether one is important. */
  note: NoteMark.nullable(),
});

const Staying = BoardReservation.extend({
  stayId: z.string(),
  checkedInAt: z.date(),
  hasOpenOrders: z.boolean(),
});

const staying = async (tx: Tx, propertyId: string, narrow: SQL | undefined) => {
  const guests = await selectListed(tx)
    .where(
      and(eq(reservations.propertyId, propertyId), eq(reservations.status, 'checked_in'), narrow),
    )
    .orderBy(asc(reservations.checkOut), asc(reservations.id))
    .limit(2000);

  const open = guests.length
    ? await tx
        .select({ id: stays.id, reservationId: stays.reservationId, at: stays.checkedInAt })
        .from(stays)
        .where(
          inArray(
            stays.reservationId,
            guests.map((guest) => guest.id),
          ),
        )
    : [];

  const byReservation = new Map(open.map((stay) => [stay.reservationId, stay]));

  return guests.flatMap((guest) => {
    const stay = byReservation.get(guest.id);

    return stay ? [{ ...guest, stayId: stay.id, checkedInAt: stay.at }] : [];
  });
};

const statesOfRooms = async (tx: Tx, today: string, roomIds: string[]) => {
  const rows = roomIds.length
    ? await tx
        .select({ id: rooms.id, state: stateOn(today) })
        .from(rooms)
        .where(inArray(rooms.id, roomIds))
    : [];

  return new Map(rows.map(({ id, state }) => [id, state]));
};

const balancesOfReservations = async (tx: Tx, ids: string[]) => {
  if (!ids.length) return new Map<string, number>();

  const rows = await tx
    .select({ id: folios.id, reservationId: folios.reservationId })
    .from(folios)
    .where(inArray(folios.reservationId, ids));

  const totals = await totalsOf(
    tx,
    rows.map((folio) => folio.id),
  );

  const balances = new Map<string | null, number>();

  // A stay with split folios owes what all of them owe together.
  for (const { id, reservationId } of rows) {
    balances.set(
      reservationId,
      (balances.get(reservationId) ?? 0) + (totals.get(id)?.balance ?? 0),
    );
  }

  return balances;
};

export const board = reads(PERMISSIONS.reservationView)
  .use(inProperty())
  .route({
    summary:
      'Get the front desk board of a property for today: arrivals, overdue arrivals, departures, in house, narrowed by a search and the reservation list’s filter',
  })
  .input(Narrow.extend({ propertyId: Id }))
  .output(
    z.object({
      today: z.string(),
      arrivals: z.array(BoardReservation),
      overdue: z.array(BoardReservation),
      departures: z.array(Staying),
      inHouse: z.array(Staying),
    }),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    const property = await loadProperty(tx, input.propertyId);
    const { today } = await rulesFor(tx, property);

    const narrow = narrowed(input, {
      fields: RESERVATION_FILTER,
      search: RESERVATION_SEARCH,
      userId: member.userId,
    });

    const expected = (when: ReturnType<typeof eq>) =>
      selectListed(tx)
        .where(
          and(
            eq(reservations.propertyId, property.id),
            eq(reservations.status, 'confirmed'),
            isNull(reservations.archivedAt),
            when,
            narrow,
          ),
        )
        .orderBy(asc(reservations.checkIn), asc(reservations.id))
        .limit(1000);

    const arrivals = await expected(eq(reservations.checkIn, today));
    const overdue = await expected(lt(reservations.checkIn, today));
    const guests = await staying(tx, property.id, narrow);
    const rows = [...arrivals, ...overdue, ...guests];
    const roomIds = [...new Set(rows.flatMap(({ roomId }) => (roomId ? [roomId] : [])))];
    const states = await statesOfRooms(tx, today, roomIds);

    const balances = member.can(PERMISSIONS.folioView)
      ? await balancesOfReservations(
          tx,
          rows.map(({ id }) => id),
        )
      : new Map<string, number>();

    const marks = await noteMarksOf(
      tx,
      rows.map(({ id }) => id),
    );

    const withDetails = <Row extends Pick<ReservationRow, 'id' | 'roomId'>>(row: Row) => ({
      ...row,
      roomState: row.roomId ? (states.get(row.roomId) ?? null) : null,
      balance: balances.get(row.id) ?? null,
      note: marks.get(row.id) ?? null,
    });

    const openOrders = await reservationsWithOpenOrders(
      tx,
      guests.map(({ id }) => id),
    );

    const inHouse = guests.map((guest) => ({
      ...withDetails(guest),
      hasOpenOrders: openOrders.has(guest.id),
    }));

    return {
      today,
      arrivals: arrivals.map(withDetails),
      overdue: overdue.map(withDetails),
      departures: inHouse.filter((guest) => guest.checkOut <= today),
      inHouse,
    };
  });
