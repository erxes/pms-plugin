import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { reservations } from '#/db/schema/reservations.ts';
import {
  assertAvailable,
  assertRoomFree,
  lockRoomTypes,
  type RoomTypeRow,
} from '#/modules/inventory/availability.ts';
import { loadRoom, type RoomRow } from '#/modules/rooms/services/status.ts';
import { assertBefore, reservationColumns, type ReservationRow } from '../models/model.ts';
import { fail, found } from '#/lib/errors.ts';

export interface Place {
  booked: RoomTypeRow;
  inventory: RoomTypeRow;
  room: RoomRow | null;
}

export interface Placed {
  propertyId: string;
  roomTypeId: string;
  roomId: string | null;
}

export const placeOf = async (tx: Tx, placed: Placed): Promise<Place> => {
  const room = placed.roomId ? await loadRoom(tx, placed.roomId) : null;

  if (room && room.propertyId !== placed.propertyId) {
    throw fail('WRONG_PROPERTY', 'That room is in another property', { field: 'roomId' });
  }

  const types = await lockRoomTypes(tx, [placed.roomTypeId, room?.roomTypeId]);
  const byId = (id: string) => types.find((type) => type.id === id);
  const booked = found(byId(placed.roomTypeId), 'room_type');

  if (booked.propertyId !== placed.propertyId) {
    throw fail('WRONG_PROPERTY', 'That room type is in another property', { field: 'roomTypeId' });
  }

  return {
    booked,
    inventory: found(byId(room?.roomTypeId ?? booked.id), 'room_type'),
    room,
  };
};

export interface Wanted {
  id?: string;
  propertyId: string;
  checkIn: string;
  checkOut: string;
  originalCheckIn?: string;
  exceptHoldId?: string | null;
}

export const assertPlaceFree = async (tx: Tx, wanted: Wanted, place: Place) => {
  await assertAvailable(tx, {
    propertyId: wanted.propertyId,
    roomType: place.inventory,
    checkIn: wanted.checkIn,
    checkOut: wanted.checkOut,
    exceptReservationId: wanted.id,
    exceptHoldId: wanted.exceptHoldId,
  });

  if (place.room) {
    await assertRoomFree(tx, {
      room: place.room,
      checkIn: wanted.checkIn,
      checkOut: wanted.checkOut,
      originalCheckIn: wanted.originalCheckIn,
      exceptReservationId: wanted.id,
    });
  }
};

export const payloadOf = (reservation: ReservationRow) => ({
  reservationId: reservation.id,
  number: reservation.number,
  propertyId: reservation.propertyId,
  roomTypeId: reservation.roomTypeId,
  roomId: reservation.roomId,
  ratePlanId: reservation.ratePlanId,
  groupId: reservation.groupId,
  channel: reservation.channel,
  checkIn: reservation.checkIn,
  checkOut: reservation.checkOut,
  adults: reservation.adults,
  children: reservation.children,
  status: reservation.status,
  total: reservation.totalAmount,
  currency: reservation.currency,
  externalReference: reservation.externalReference,
});

export const confirmReservation = async (
  tx: Tx,
  member: PluginMember,
  held: { reservation: ReservationRow; place: Place },
) => {
  const { reservation, place } = held;

  assertBefore(reservation, ['pending']);
  await assertPlaceFree(tx, reservation, place);

  const [saved] = await tx
    .update(reservations)
    .set({ status: 'confirmed', confirmedAt: new Date(), heldUntil: null })
    .where(eq(reservations.id, reservation.id))
    .returning(reservationColumns);

  const confirmed = found(saved, 'reservation');

  await publishEvent(tx, {
    orgId: member.orgId,
    type: 'pms.reservation.confirmed',
    entityType: 'reservation',
    entityId: confirmed.id,
    customerId: confirmed.customerId,
    payload: payloadOf(confirmed),
    summary: `Reservation ${confirmed.number} confirmed, ${confirmed.checkIn} to ${confirmed.checkOut}`,
    actorUserId: member.userId,
  });

  return confirmed;
};
