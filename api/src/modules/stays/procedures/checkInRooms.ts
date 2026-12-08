import { and, asc, eq, inArray, notExists, or } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { READY_STATUSES, rooms } from '#/db/schema/property.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { todayIn } from '#/lib/dates.ts';
import { found } from '#/lib/errors.ts';
import { Id } from '#/lib/validation.ts';
import {
  blocksInRoom,
  nightsOfProperty,
  reservationsInRoom,
} from '#/modules/inventory/queries/availability.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { byRoomNumber } from '#/modules/rooms/services/order.ts';
import { assertBefore, reservationColumns } from '#/modules/reservations/models/model.ts';
import { Room, stateOn } from '#/modules/rooms/services/status.ts';
import { reads } from '#/orpc.ts';
import { ofRecord, Within } from '#/modules/access/scope.ts';

export const checkInRooms = reads(PERMISSIONS.stayManage)
  .use(ofRecord('reservation', 'reservationId'))
  .route({
    summary: 'List the ready, free rooms a confirmed reservation can be checked in to today',
  })
  .input(Within.extend({ reservationId: Id }))
  .output(z.object({ items: z.array(Room.pick({ id: true, number: true, state: true })) }))
  .handler(async ({ input, context: { tx } }) => {
    const [row] = await tx
      .select(reservationColumns)
      .from(reservations)
      .where(eq(reservations.id, input.reservationId));

    const reservation = found(row, 'reservation');

    assertBefore(reservation, ['confirmed']);

    const property = await loadProperty(tx, reservation.propertyId);
    const today = todayIn(property.timezone);
    const checkIn = today > reservation.checkIn ? today : reservation.checkIn;

    if (checkIn >= reservation.checkOut) return { items: [] };

    const wanted = {
      room: rooms,
      checkIn,
      checkOut: reservation.checkOut,
      originalCheckIn: checkIn > reservation.checkIn ? reservation.checkIn : undefined,
      exceptReservationId: reservation.id,
    };

    const state = stateOn(today);

    const ready = await tx
      .select({ id: rooms.id, number: rooms.number, roomTypeId: rooms.roomTypeId, state })
      .from(rooms)
      .where(
        and(
          eq(rooms.propertyId, property.id),
          or(
            eq(rooms.roomTypeId, reservation.roomTypeId),
            reservation.roomId ? eq(rooms.id, reservation.roomId) : undefined,
          ),
          eq(rooms.sellable, true),
          inArray(state, READY_STATUSES),
          notExists(reservationsInRoom(tx, wanted)),
          notExists(blocksInRoom(tx, wanted)),
        ),
      )
      .orderBy(...byRoomNumber(), asc(rooms.id));

    if (!ready.length) return { items: [] };

    const nights = await nightsOfProperty(tx, {
      propertyId: property.id,
      roomTypeIds: [...new Set(ready.map((room) => room.roomTypeId))],
      from: wanted.checkIn,
      to: wanted.checkOut,
      exceptReservationId: wanted.exceptReservationId,
    });

    const full = new Set(
      nights.filter((night) => night.available < 1).map((night) => night.roomTypeId),
    );

    return {
      items: ready.flatMap(({ roomTypeId, ...room }) => (full.has(roomTypeId) ? [] : [room])),
    };
  });
