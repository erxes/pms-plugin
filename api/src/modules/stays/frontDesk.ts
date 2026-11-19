import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { READY_STATUSES } from '#/db/schema/property.ts';
import { reservationGuests, reservations, stayRooms, stays } from '#/db/schema/reservations.ts';
import { addDays, timeIn } from '#/lib/dates.ts';
import { needs, writes } from '#/orpc.ts';
import {
  balanceChanged,
  closeIfSettled,
  discountCharge,
  discountLines,
  type FolioRow,
  folioOfReservation,
  postItems,
  roomCharges,
  roomNightsFrom,
  totalOf,
  voidItems,
} from '../folios/model.ts';
import { assertDetailsGiven } from '../guests/required.ts';
import { createTask } from '../housekeeping/model.ts';
import { loadProperty, rulesFor } from '../properties/properties.ts';
import { shortened } from '../rates/quote.ts';
import { assertBefore, lockReservation, type ReservationRow } from '../reservations/model.ts';
import { assertPlaceFree, placeOf } from '../reservations/place.ts';
import { changeRoomStatus, loadRoom, type RoomRow, roomWithState } from '../rooms/status.ts';
import { Id, Text } from '../shared.ts';
import { lockStay, Stay, stayColumns } from './model.ts';
import { assertNoOpenOrders } from '../services/model.ts';
import { reopened, voidPendingInvoices } from '../folios/invoices.ts';
import { fail, found } from '#/errors.ts';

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

const checkIn = writes(PERMISSIONS.stayManage)
  .input(
    z.object({
      reservationId: Id,
      roomId: Id.optional(),
      idVerified: z.boolean().default(false),
      notes: Text.default(''),
    }),
  )
  .output(Stay)
  .handler(async ({ input, context: { tx, member } }) => {
    const reservation = await lockReservation(tx, input.reservationId);

    assertBefore(reservation, ['confirmed']);

    const property = await loadProperty(tx, reservation.propertyId);
    const rules = await rulesFor(tx, member, property);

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
      { ...reservation, checkIn: late ? rules.today : reservation.checkIn },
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
  });

interface Arrival {
  reservation: ReservationRow;
  room: RoomRow;
  productId: string | null;
  guestId: string;
  idVerified: boolean;
  notes: string;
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
      notes: arrival.notes,
    })
    .returning(stayColumns);

  const stay = found(saved, 'stay');

  await tx.insert(stayRooms).values({
    orgId: member.orgId,
    stayId: stay.id,
    roomId: room.id,
    reason: 'Check-in',
    movedBy: member.userId,
  });
  await changeRoomStatus(tx, member, room, {
    status: 'occupied',
    reason: `Check-in ${reservation.number}`,
  });

  const folio = await folioOfReservation(tx, reservation.id);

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
    reason: 'Room charges posted at check-in',
    actorUserId: member.userId,
  });
  await publishEvent(tx, {
    orgId: member.orgId,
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
    summary: `Checked in to room ${room.number} (${reservation.number})`,
    actorUserId: member.userId,
  });

  return stay;
};

const leaveEarly = async (
  tx: Tx,
  member: PluginMember,
  leaving: { reservation: ReservationRow; folio: FolioRow; today: string },
) => {
  const { reservation, today } = leaving;
  const firstMorning = addDays(reservation.checkIn, 1);
  const departure = today > firstMorning ? today : firstMorning;

  if (departure >= reservation.checkOut) return;

  const price = shortened(reservation.price, departure);
  const unused = await roomNightsFrom(tx, reservation.id, departure);
  const discounts = await discountLines(tx, reservation.id, leaving.folio.id);
  const reason = `Left on ${today}, before ${reservation.checkOut}`;

  // Nights come off a folio closed during the stay too: it opens again, so the refund is seen.
  const folio =
    unused.length || discounts.length ? await reopened(tx, leaving.folio) : leaving.folio;

  await voidItems(tx, member, {
    itemIds: [...unused, ...discounts].map((item) => item.id),
    reason,
  });

  if (discounts.length) await postItems(tx, member, folio, discountCharge(reservation.id, price));

  await tx
    .update(reservations)
    .set({ checkOut: departure, price, totalAmount: price.total })
    .where(eq(reservations.id, reservation.id));
  await balanceChanged(tx, folio, { orgId: member.orgId, reason, actorUserId: member.userId });
};

const checkOut = writes(PERMISSIONS.stayManage)
  .input(z.object({ id: Id, leaveBalance: z.boolean().default(false) }))
  .output(Stay)
  .handler(async ({ input, context: { tx, member } }) => {
    const stay = await lockStay(tx, input.id);

    if (stay.status !== 'in_house')
      throw fail('WRONG_STATUS', 'This guest has already checked out', { status: stay.status });

    const reservation = await lockReservation(tx, stay.reservationId);

    await assertNoOpenOrders(tx, reservation);

    const property = await loadProperty(tx, stay.propertyId);
    const rules = await rulesFor(tx, member, property);
    const folio = await folioOfReservation(tx, reservation.id);

    await leaveEarly(tx, member, { reservation, folio, today: rules.today });

    const { balance } = await totalOf(tx, folio.id);

    if (balance > 0 && rules.settleAtCheckOut && !input.leaveBalance) {
      throw fail('BALANCE_DUE', `Folio ${folio.number} is not paid in full`, {
        balance,
        folioId: folio.id,
      });
    }

    if (balance > 0 && rules.settleAtCheckOut) {
      needs(member, PERMISSIONS.folioClose, 'check out with a balance');
    }

    const late =
      rules.today > reservation.checkOut ||
      (rules.today === reservation.checkOut && timeIn(property.timezone) > rules.checkOutTime);

    return depart(tx, member, { stayId: stay.id, reservation, balance, late });
  });

interface Departure {
  stayId: string;
  reservation: ReservationRow;
  balance: number;
  late: boolean;
}

const depart = async (tx: Tx, member: PluginMember, departure: Departure) => {
  const { reservation } = departure;

  const [saved] = await tx
    .update(stays)
    .set({ status: 'checked_out', checkedOutAt: new Date(), checkedOutBy: member.userId })
    .where(eq(stays.id, departure.stayId))
    .returning(stayColumns);

  const stay = found(saved, 'stay');
  const room = await loadRoom(tx, stay.roomId);
  const folio = await folioOfReservation(tx, reservation.id);

  await tx
    .update(stayRooms)
    .set({ toAt: new Date() })
    .where(and(eq(stayRooms.stayId, stay.id), isNull(stayRooms.toAt)));
  await tx
    .update(reservations)
    .set({ status: 'checked_out' })
    .where(eq(reservations.id, reservation.id));
  await changeRoomStatus(tx, member, room, {
    status: 'vacant_dirty',
    reason: `Check-out ${reservation.number}`,
  });
  await createTask(tx, member, {
    propertyId: stay.propertyId,
    roomId: room.id,
    roomNumber: room.number,
    type: 'checkout',
    stayId: stay.id,
  });
  await closeIfSettled(tx, member, folio);

  if (departure.balance <= 0) await voidPendingInvoices(tx, member.orgId, folio.id);

  await publishEvent(tx, {
    orgId: member.orgId,
    type: 'pms.stay.checked_out',
    entityType: 'reservation',
    entityId: reservation.id,
    customerId: reservation.customerId,
    payload: {
      stayId: stay.id,
      reservationId: reservation.id,
      number: reservation.number,
      propertyId: stay.propertyId,
      roomId: room.id,
      roomNumber: room.number,
      late: departure.late,
      balance: departure.balance,
      checkedOutAt: stay.checkedOutAt?.toISOString() ?? null,
    },
    summary: `Checked out of room ${room.number} (${reservation.number})`,
    actorUserId: member.userId,
  });

  return stay;
};

export const frontDeskProcedures = { checkIn, checkOut };
