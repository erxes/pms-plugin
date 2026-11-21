import { and, asc, eq, inArray, isNull, lt } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { reservations, stayRooms, stays } from '#/db/schema/reservations.ts';
import { addDays } from '#/lib/dates.ts';
import { reads, writes } from '#/orpc.ts';
import { folioOfReservation, postItems, roomCharges } from '#/modules/folios/models/model.ts';
import { balanceChanged } from '#/modules/folios/services/balances.ts';
import { createTask } from '#/modules/housekeeping/models/model.ts';
import { loadProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import { loadRatePlan, quote } from '#/modules/rates/services/quote.ts';
import {
  lockReservation,
  ReservationListed,
  reservationColumns,
  selectListed,
} from '#/modules/reservations/models/model.ts';
import { assertPlaceFree, payloadOf, placeOf } from '#/modules/reservations/services/place.ts';
import { changeRoomStatus, loadRoom } from '#/modules/rooms/services/status.ts';
import { changesSomething, Day, Id, NOTHING_TO_CHANGE, Short, Text } from '#/lib/validation.ts';
import { assertReady } from '../services/checkIn.ts';
import {
  lockStay,
  roomsOfStay,
  Stay,
  stayColumns,
  StayRoom,
  type StayRow,
} from '../models/model.ts';
import { fail, found } from '#/lib/errors.ts';

const inHouse = (stay: StayRow) => {
  if (stay.status !== 'in_house')
    throw fail('WRONG_STATUS', 'This guest has already checked out', { status: stay.status });
};

const move = writes(PERMISSIONS.stayManage)
  .input(z.object({ id: Id, roomId: Id, reason: Short.default('') }))
  .output(Stay)
  .handler(async ({ input, context: { tx, member } }) => {
    const stay = await lockStay(tx, input.id);

    inHouse(stay);

    if (stay.roomId === input.roomId)
      throw fail('ALREADY_IN_ROOM', 'The guest is already in that room');

    const reservation = await lockReservation(tx, stay.reservationId);
    const property = await loadProperty(tx, stay.propertyId);
    const { today } = await rulesFor(tx, member, property);
    const place = await placeOf(tx, { ...reservation, roomId: input.roomId });
    const from = today > reservation.checkIn ? today : reservation.checkIn;
    const until = reservation.checkOut > from ? reservation.checkOut : addDays(from, 1);
    const room = found(place.room ?? undefined, 'room');

    await assertPlaceFree(tx, { ...reservation, checkIn: from, checkOut: until }, place);
    await assertReady(tx, room, today);

    const previous = await loadRoom(tx, stay.roomId);

    await tx
      .update(stayRooms)
      .set({ toAt: new Date() })
      .where(and(eq(stayRooms.stayId, stay.id), isNull(stayRooms.toAt)));
    await tx.insert(stayRooms).values({
      orgId: member.orgId,
      stayId: stay.id,
      roomId: room.id,
      reason: input.reason,
      movedBy: member.userId,
    });
    await tx
      .update(reservations)
      .set({ roomId: room.id })
      .where(eq(reservations.id, reservation.id));

    const [saved] = await tx
      .update(stays)
      .set({ roomId: room.id })
      .where(eq(stays.id, stay.id))
      .returning(stayColumns);

    const reason = `Room move ${reservation.number}`;

    await changeRoomStatus(tx, member, previous, { status: 'vacant_dirty', reason });
    await changeRoomStatus(tx, member, room, { status: 'occupied', reason });
    await createTask(tx, member, {
      propertyId: stay.propertyId,
      roomId: previous.id,
      roomNumber: previous.number,
      type: 'checkout',
      stayId: stay.id,
    });
    await publishEvent(tx, {
      orgId: member.orgId,
      type: 'pms.stay.room_moved',
      entityType: 'reservation',
      entityId: reservation.id,
      customerId: reservation.customerId,
      payload: {
        stayId: stay.id,
        reservationId: reservation.id,
        number: reservation.number,
        propertyId: stay.propertyId,
        fromRoomId: previous.id,
        fromRoomNumber: previous.number,
        toRoomId: room.id,
        toRoomNumber: room.number,
        reason: input.reason,
      },
      summary: `Moved from room ${previous.number} to ${room.number} (${reservation.number})`,
      actorUserId: member.userId,
    });

    return found(saved, 'stay');
  });

const extend = writes(PERMISSIONS.stayManage)
  .input(z.object({ id: Id, checkOut: Day }))
  .output(Stay)
  .handler(async ({ input, context: { tx, member } }) => {
    const stay = await lockStay(tx, input.id);

    inHouse(stay);

    const reservation = await lockReservation(tx, stay.reservationId);

    if (input.checkOut <= reservation.checkOut) {
      throw fail('NOT_LATER', `The stay already runs to ${reservation.checkOut}`, {
        checkOut: reservation.checkOut,
      });
    }

    const place = await placeOf(tx, reservation);
    const added = { ...reservation, checkIn: reservation.checkOut, checkOut: input.checkOut };

    await assertPlaceFree(tx, added, place);

    const price = await quote(tx, {
      ...reservation,
      checkOut: input.checkOut,
      plan: await loadRatePlan(tx, reservation.ratePlanId),
      roomType: place.booked,
      discount: reservation.price.discount,
      taxPercent: reservation.price.taxPercent,
      taxIncluded: reservation.price.taxIncluded,
      keep: reservation.price,
    });

    const [saved] = await tx
      .update(reservations)
      .set({ checkOut: input.checkOut, price, totalAmount: price.total })
      .where(eq(reservations.id, reservation.id))
      .returning(reservationColumns);

    const extended = found(saved, 'reservation');
    const folio = await folioOfReservation(tx, extended.id);

    await postItems(
      tx,
      member,
      folio,
      roomCharges({
        reservationId: extended.id,
        price,
        from: reservation.checkOut,
        productId: place.booked.productId,
        withDiscount: false,
      }),
    );
    await balanceChanged(tx, folio, {
      orgId: member.orgId,
      reason: `Stay extended to ${input.checkOut}`,
      actorUserId: member.userId,
    });
    await publishEvent(tx, {
      orgId: member.orgId,
      type: 'pms.reservation.updated',
      entityType: 'reservation',
      entityId: extended.id,
      customerId: extended.customerId,
      payload: {
        ...payloadOf(extended),
        previousTotal: reservation.totalAmount,
        change: 'stay extended',
        fee: 0,
      },
      summary: `Reservation ${extended.number}: stay extended to ${input.checkOut}`,
      actorUserId: member.userId,
    });

    return stay;
  });

const update = writes(PERMISSIONS.stayManage)
  .input(
    z
      .object({ id: Id, idVerified: z.boolean().optional(), notes: Text.optional() })
      .refine(changesSomething('id'), NOTHING_TO_CHANGE),
  )
  .output(Stay)
  .handler(async ({ input: { id, ...fields }, context: { tx } }) => {
    const [saved] = await tx
      .update(stays)
      .set(fields)
      .where(eq(stays.id, id))
      .returning(stayColumns);

    return found(saved, 'stay');
  });

const get = reads(PERMISSIONS.reservationView)
  .input(z.object({ id: Id }))
  .output(Stay.extend({ rooms: z.array(StayRoom) }))
  .handler(async ({ input, context: { tx } }) => {
    const [stay] = await tx.select(stayColumns).from(stays).where(eq(stays.id, input.id));

    return { ...found(stay, 'stay'), rooms: await roomsOfStay(tx, input.id) };
  });

const Staying = ReservationListed.extend({ stayId: z.string(), checkedInAt: z.date() });

const staying = async (tx: Tx, propertyId: string) => {
  const guests = await selectListed(tx)
    .where(and(eq(reservations.propertyId, propertyId), eq(reservations.status, 'checked_in')))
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

const board = reads(PERMISSIONS.reservationView)
  .input(z.object({ propertyId: Id }))
  .output(
    z.object({
      today: z.string(),
      arrivals: z.array(ReservationListed),
      overdue: z.array(ReservationListed),
      departures: z.array(Staying),
      inHouse: z.array(Staying),
    }),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    const property = await loadProperty(tx, input.propertyId);
    const { today } = await rulesFor(tx, member, property);

    const expected = (when: ReturnType<typeof eq>) =>
      selectListed(tx)
        .where(
          and(eq(reservations.propertyId, property.id), eq(reservations.status, 'confirmed'), when),
        )
        .orderBy(asc(reservations.checkIn), asc(reservations.id))
        .limit(1000);

    const guests = await staying(tx, property.id);

    return {
      today,
      arrivals: await expected(eq(reservations.checkIn, today)),
      overdue: await expected(lt(reservations.checkIn, today)),
      departures: guests.filter((guest) => guest.checkOut <= today),
      inHouse: guests,
    };
  });

export const stayProcedures = { move, extend, update, get, board };
