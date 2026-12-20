import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { publishEvent } from '#/db/outbox.ts';
import { reservations, stayRooms, stays } from '#/db/schema/reservations.ts';
import { addDays } from '#/lib/dates.ts';
import { reads, writes } from '#/orpc.ts';
import { ofRecord, Within } from '#/modules/access/scope.ts';
import { postItems, roomCharges } from '#/modules/folios/models/model.ts';
import { roomFolioOf } from '#/modules/folios/services/groups.ts';
import { balanceChanged } from '#/modules/folios/services/balances.ts';
import { cleanAfterDeparture } from '#/modules/housekeeping/services/afterDeparture.ts';
import { loadProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import { loadRatePlan, quote } from '#/modules/rates/services/quote.ts';
import { lockReservation, reservationColumns } from '#/modules/reservations/models/model.ts';
import { assertPlaceFree, payloadOf, placeOf } from '#/modules/reservations/services/place.ts';
import { changeRoomStatus, loadRoom } from '#/modules/rooms/services/status.ts';
import { changesSomething, Day, Id, NOTHING_TO_CHANGE, Short } from '#/lib/validation.ts';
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
import { board } from './board.ts';
import { checkInRooms } from './checkInRooms.ts';
import { roomCause, summary, folioReason } from '#/manifest/summaries.ts';

const inHouse = (stay: StayRow) => {
  if (stay.status !== 'in_house')
    throw fail('WRONG_STATUS', 'This guest has already checked out', { status: stay.status });
};

const move = writes(PERMISSIONS.stayManage)
  .use(ofRecord('stay'))
  .route({
    summary:
      'Move an in-house guest to another ready room; the old room turns dirty with a housekeeping task',
  })
  .input(Within.extend({ id: Id, roomId: Id, reason: Short.default('') }))
  .output(Stay)
  .handler(async ({ input, context: { tx, member } }) => {
    const stay = await lockStay(tx, input.id);

    inHouse(stay);

    if (stay.roomId === input.roomId)
      throw fail('ALREADY_IN_ROOM', 'The guest is already in that room');

    const reservation = await lockReservation(tx, stay.reservationId);
    const property = await loadProperty(tx, stay.propertyId);
    const { today } = await rulesFor(tx, property);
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

    const { number } = reservation;

    await changeRoomStatus(tx, member, previous, {
      status: 'vacant_dirty',
      cause: roomCause('is vacant and dirty: {{number}} moved out', { number }),
    });
    await changeRoomStatus(tx, member, room, {
      status: 'occupied',
      cause: roomCause('is occupied: {{number}} moved in', { number }),
    });
    await cleanAfterDeparture(tx, member, { room: previous, stayId: stay.id });
    await publishEvent(tx, {
      orgId: member.orgId,
      propertyId: stay.propertyId,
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
      summary: summary('Moved from room {{from}} to {{to}} ({{number}})', {
        from: previous.number,
        to: room.number,
        number: reservation.number,
      }),
      actorUserId: member.userId,
    });

    return found(saved, 'stay');
  });

const extend = writes(PERMISSIONS.stayManage)
  .use(ofRecord('stay'))
  .route({
    summary:
      'Extend an in-house stay to a later YYYY-MM-DD check-out and post the added nights to the folio',
  })
  .input(Within.extend({ id: Id, checkOut: Day }))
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
      booker: { orgId: member.orgId, customerId: reservation.customerId },
    });

    const [saved] = await tx
      .update(reservations)
      .set({ checkOut: input.checkOut, price, totalAmount: price.total })
      .where(eq(reservations.id, reservation.id))
      .returning(reservationColumns);

    const extended = found(saved, 'reservation');
    const folio = await roomFolioOf(tx, extended);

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
      reason: folioReason('Stay extended to {{checkOut}}', { checkOut: input.checkOut }),
      actorUserId: member.userId,
    });
    await publishEvent(tx, {
      orgId: member.orgId,
      propertyId: extended.propertyId,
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
      summary: summary('Reservation {{number}}: stay extended to {{checkOut}}', {
        number: extended.number,
        checkOut: input.checkOut,
      }),
      actorUserId: member.userId,
    });

    return stay;
  });

const update = writes(PERMISSIONS.stayManage)
  .use(ofRecord('stay'))
  .route({ summary: 'Set the ID-verified flag of a stay' })
  .input(
    Within.extend({ id: Id, idVerified: z.boolean().optional() }).refine(
      changesSomething('id', 'propertyId'),
      NOTHING_TO_CHANGE,
    ),
  )
  .output(Stay)
  .handler(async ({ input: { id, propertyId: _property, ...fields }, context: { tx } }) => {
    const [saved] = await tx
      .update(stays)
      .set(fields)
      .where(eq(stays.id, id))
      .returning(stayColumns);

    return found(saved, 'stay');
  });

const get = reads(PERMISSIONS.reservationView)
  .use(ofRecord('stay'))
  .route({ summary: 'Get one stay with the rooms it has used' })
  .input(Within.extend({ id: Id }))
  .output(Stay.extend({ rooms: z.array(StayRoom) }))
  .handler(async ({ input, context: { tx } }) => {
    const [stay] = await tx.select(stayColumns).from(stays).where(eq(stays.id, input.id));

    return { ...found(stay, 'stay'), rooms: await roomsOfStay(tx, input.id) };
  });

export const stayProcedures = { move, extend, update, get, board, checkInRooms };
