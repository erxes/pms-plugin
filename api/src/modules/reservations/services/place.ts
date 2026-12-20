import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { publishEvent, recordAudit } from '#/db/outbox.ts';
import { reservations } from '#/db/schema/reservations.ts';
import {
  assertAvailable,
  assertRoomFree,
  lockRoomTypes,
  type RoomTypeRow,
} from '#/modules/inventory/availability.ts';
import { loadRoom, type RoomRow } from '#/modules/rooms/services/status.ts';
import { assertBefore, reservationColumns, type ReservationRow } from '../models/model.ts';
import { daysBetween } from '#/lib/dates.ts';
import { fail, found } from '#/lib/errors.ts';
import { filled } from '#/lib/sentences.ts';
import { type ReservationChange, reservationChange, summary } from '#/manifest/summaries.ts';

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

  await announceConfirmed(tx, member, confirmed, place.booked);

  return confirmed;
};

/** Keep a pending reservation's room until `heldUntil`, or move the deadline of a held one. */
export const holdReservation = async (
  tx: Tx,
  member: PluginMember,
  held: { reservation: ReservationRow; place: Place; heldUntil: Date },
) => {
  const { reservation, place, heldUntil } = held;

  assertBefore(reservation, ['pending']);
  await assertPlaceFree(tx, reservation, place);

  const [saved] = await tx
    .update(reservations)
    .set({ heldUntil })
    .where(eq(reservations.id, reservation.id))
    .returning(reservationColumns);

  const after = found(saved, 'reservation');

  await announceUpdated(tx, member, {
    before: reservation,
    after,
    what: reservationChange('held until {{until}}', { until: heldUntil.toISOString() }),
  });

  return after;
};

export const announceCreated = (tx: Tx, member: PluginMember, reservation: ReservationRow) =>
  publishEvent(tx, {
    orgId: member.orgId,
    propertyId: reservation.propertyId,
    type: 'pms.reservation.created',
    entityType: 'reservation',
    entityId: reservation.id,
    customerId: reservation.customerId,
    payload: {
      ...payloadOf(reservation),
      heldUntil: reservation.heldUntil?.toISOString() ?? null,
    },
    summary: summary('Reservation {{number}}, {{checkIn}} to {{checkOut}}', {
      number: reservation.number,
      checkIn: reservation.checkIn,
      checkOut: reservation.checkOut,
    }),
    actorUserId: member.userId,
  });

// The room type's name and the nights go with it, so an automation can write the letter.
export const announceConfirmed = (
  tx: Tx,
  member: PluginMember,
  confirmed: ReservationRow,
  roomType: RoomTypeRow,
) =>
  publishEvent(tx, {
    orgId: member.orgId,
    propertyId: confirmed.propertyId,
    type: 'pms.reservation.confirmed',
    entityType: 'reservation',
    entityId: confirmed.id,
    customerId: confirmed.customerId,
    payload: {
      ...payloadOf(confirmed),
      roomTypeName: roomType.name,
      nightCount: daysBetween(confirmed.checkIn, confirmed.checkOut),
    },
    summary: summary('Reservation {{number}} confirmed, {{checkIn}} to {{checkOut}}', {
      number: confirmed.number,
      checkIn: confirmed.checkIn,
      checkOut: confirmed.checkOut,
    }),
    actorUserId: member.userId,
  });

export const announceUpdated = async (
  tx: Tx,
  member: PluginMember,
  change: {
    before: ReservationRow;
    after: ReservationRow;
    what: ReservationChange;
    fee?: number;
  },
) => {
  const { before, after, what, fee = 0 } = change;
  // The change in English, as notifications read it.
  const said = filled(what.text, what.values);

  await publishEvent(tx, {
    orgId: member.orgId,
    propertyId: after.propertyId,
    type: 'pms.reservation.updated',
    entityType: 'reservation',
    entityId: after.id,
    customerId: after.customerId,
    payload: { ...payloadOf(after), previousTotal: before.totalAmount, change: said, fee },
    summary: {
      text: `Reservation {{number}}: ${what.text}`,
      values: { ...what.values, number: after.number },
    },
    actorUserId: member.userId,
  });

  if (after.totalAmount !== before.totalAmount) {
    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'pms.reservation.repriced',
      targetType: 'reservation',
      targetId: after.id,
      targetLabel: after.number,
      changes: { from: before.totalAmount, to: after.totalAmount, change: said, fee },
    });
  }
};
