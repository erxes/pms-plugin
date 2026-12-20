import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { READY_STATUSES } from '#/db/schema/property.ts';
import { reservationGuests, reservations, stayRooms, stays } from '#/db/schema/reservations.ts';
import { fail, found } from '#/lib/errors.ts';
import { timeIn } from '#/lib/dates.ts';
import { writes } from '#/orpc.ts';
import { ofRecord, Within } from '#/modules/access/scope.ts';
import { balanceChanged } from '#/modules/folios/services/balances.ts';
import { postItems, roomCharges } from '#/modules/folios/models/model.ts';
import { roomFolioOf } from '#/modules/folios/services/groups.ts';
import { assertDetailsGiven } from '#/modules/guests/rules/required.ts';
import { loadProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import {
  assertBefore,
  lockReservation,
  type ReservationRow,
} from '#/modules/reservations/models/model.ts';
import { assertPlaceFree, placeOf } from '#/modules/reservations/services/place.ts';
import { changeRoomStatus, type RoomRow, roomWithState } from '#/modules/rooms/services/status.ts';
import { Id } from '#/lib/validation.ts';
import { NoteText } from '#/modules/notes/models/model.ts';
import { CHECK_IN_NOTE_MAX, CHECK_IN_PREFIX } from '#/modules/notes/rules/limits.ts';
import { addTypedNote } from '#/modules/notes/services/notes.ts';
import { Stay, stayColumns } from '../models/model.ts';
import { roomCause, summary, folioReason } from '#/manifest/summaries.ts';

export const assertReady = async (tx: Tx, room: RoomRow, today: string) => {
  const { state } = await roomWithState(tx, room.id, today);

  if (!READY_STATUSES.some((ready) => ready === state)) {
    throw fail('ROOM_NOT_READY', `Room ${room.number} is ${state.replaceAll('_', ' ')}`, { state });
  }
};

const primaryGuestOf = async (tx: Tx, reservation: ReservationRow) => {
  const [guest] = await tx
    .select({ customerId: reservationGuests.customerId })
    .from(reservationGuests)
    .where(
      and(
        eq(reservationGuests.reservationId, reservation.id),
        eq(reservationGuests.isPrimary, true),
      ),
    );

  if (!guest?.customerId) {
    throw fail('GUEST_REQUIRED', `Add the guest who stays to ${reservation.number} first`);
  }

  return guest.customerId;
};

export const Arriving = Within.extend({
  reservationId: Id,
  roomId: Id.optional(),
  idVerified: z.boolean().default(false),
  /** Added to the reservation as a note that starts with "Check-in:". */
  notes: NoteText.max(CHECK_IN_NOTE_MAX).optional(),
});

/** Check in one confirmed reservation; a group checks in its rooms one by one in one transaction. */
export const checkInReservation = async (
  tx: Tx,
  member: PluginMember,
  input: z.infer<typeof Arriving>,
) => {
  const reservation = await lockReservation(tx, input.reservationId);

  assertBefore(reservation, ['confirmed']);

  const property = await loadProperty(tx, reservation.propertyId);
  const rules = await rulesFor(tx, property);

  if (rules.today < reservation.checkIn) {
    throw fail(
      'TOO_EARLY',
      `${reservation.number} arrives on ${reservation.checkIn}: change its dates`,
      { checkIn: reservation.checkIn },
    );
  }

  if (rules.today >= reservation.checkOut) {
    throw fail('TOO_LATE', `${reservation.number} ended on ${reservation.checkOut}`, {
      checkOut: reservation.checkOut,
    });
  }

  const place = await placeOf(tx, { ...reservation, roomId: input.roomId ?? reservation.roomId });

  if (!place.room) throw fail('ROOM_REQUIRED', 'Assign a room first');

  // A late arrival takes the room from today: a block that ended before does not refuse it.
  const late = rules.today > reservation.checkIn && rules.today < reservation.checkOut;

  await assertPlaceFree(
    tx,
    {
      ...reservation,
      checkIn: late ? rules.today : reservation.checkIn,
      originalCheckIn: late ? reservation.checkIn : undefined,
    },
    place,
  );
  await assertReady(tx, place.room, rules.today);

  const guestId = await primaryGuestOf(tx, reservation);

  await assertDetailsGiven(tx, guestId, rules.requiredGuestDetails);

  return arrive(tx, member, {
    reservation,
    room: place.room,
    productId: place.booked.productId,
    guestId,
    idVerified: input.idVerified,
    notes: input.notes,
    early: rules.today === reservation.checkIn && timeIn(property.timezone) < rules.checkInTime,
  });
};

export const checkIn = writes(PERMISSIONS.stayManage)
  .use(ofRecord('reservation', 'reservationId'))
  .route({
    summary:
      'Check in a confirmed reservation to a ready room, mark it occupied and post room charges to the folio',
  })
  .input(Arriving)
  .output(Stay)
  .handler(({ input, context: { tx, member } }) => checkInReservation(tx, member, input));

interface Arrival {
  reservation: ReservationRow;
  room: RoomRow;
  productId: string | null;
  guestId: string;
  idVerified: boolean;
  notes: string | undefined;
  early: boolean;
}

const arrive = async (tx: Tx, member: PluginMember, arrival: Arrival) => {
  const { reservation, room } = arrival;

  await tx
    .update(reservations)
    .set({ status: 'checked_in', roomId: room.id })
    .where(eq(reservations.id, reservation.id));

  const [saved] = await tx
    .insert(stays)
    .values({
      orgId: member.orgId,
      reservationId: reservation.id,
      propertyId: reservation.propertyId,
      roomId: room.id,
      checkedInBy: member.userId,
      idVerified: arrival.idVerified,
    })
    .returning(stayColumns);

  const stay = found(saved, 'stay');

  await addTypedNote(
    tx,
    member,
    { type: 'reservation', id: reservation.id },
    arrival.notes && `${CHECK_IN_PREFIX}${arrival.notes}`,
  );

  await tx.insert(stayRooms).values({
    orgId: member.orgId,
    stayId: stay.id,
    roomId: room.id,
    reason: 'Check-in',
    movedBy: member.userId,
  });
  await changeRoomStatus(tx, member, room, {
    status: 'occupied',
    cause: roomCause('is occupied: Check-in {{number}}', { number: reservation.number }),
  });

  const folio = await roomFolioOf(tx, reservation);

  await postItems(
    tx,
    member,
    folio,
    roomCharges({
      reservationId: reservation.id,
      price: reservation.price,
      productId: arrival.productId,
      withDiscount: true,
    }),
  );
  await balanceChanged(tx, folio, {
    orgId: member.orgId,
    reason: folioReason('Room charges posted at check-in', {}),
    actorUserId: member.userId,
  });
  await publishEvent(tx, {
    orgId: member.orgId,
    propertyId: reservation.propertyId,
    type: 'pms.stay.checked_in',
    entityType: 'reservation',
    entityId: reservation.id,
    customerId: reservation.customerId,
    payload: {
      stayId: stay.id,
      reservationId: reservation.id,
      number: reservation.number,
      propertyId: reservation.propertyId,
      roomId: room.id,
      roomNumber: room.number,
      guestId: arrival.guestId,
      early: arrival.early,
      checkedInAt: stay.checkedInAt.toISOString(),
    },
    summary: summary('Checked in to room {{room}} ({{number}})', {
      room: room.number,
      number: reservation.number,
    }),
    actorUserId: member.userId,
  });

  return stay;
};
