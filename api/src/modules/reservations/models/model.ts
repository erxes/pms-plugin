import { and, eq, getTableColumns } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { channelBookings } from '#/db/schema/channelBookings.ts';
import { customers } from '#/db/schema/customers.ts';
import type { CancellationTier } from '#/db/schema/property.ts';
import { rooms, roomTypes } from '#/db/schema/property.ts';
import { PriceSnapshot, reservationGuests, reservations } from '#/db/schema/reservations.ts';
import { daysBetween, MAX_NIGHTS } from '#/lib/dates.ts';
import { CancellationPolicy } from '#/lib/validation.ts';
import { fail, found } from '#/lib/errors.ts';

// `notes` is the old free text, now in `pms_notes`: nothing reads it.
const { orgId, idempotencyKey, notes, ...columns } = getTableColumns(reservations);

export const reservationColumns = columns;

type Hidden = 'orgId' | 'idempotencyKey' | 'notes';

export type ReservationRow = Omit<typeof reservations.$inferSelect, Hidden>;

export const Reservation = createSelectSchema(reservations, {
  price: PriceSnapshot,
  cancellationPolicy: CancellationPolicy,
}).omit({
  orgId: true,
  idempotencyKey: true,
  notes: true,
});

export const ReservationListed = Reservation.extend({
  customerName: z.string().nullable(),
  guestId: z.string().nullable(),
  guestName: z.string().nullable(),
  roomNumber: z.string().nullable(),
  roomTypeName: z.string(),
  /** The OTA's code (CTP, BDC) when an OTA booking made the reservation. */
  ota: z.string().nullable(),
});

export const booker = alias(customers, 'booker');

const listedColumns = {
  ...columns,
  customerName: booker.name,
  guestId: reservationGuests.customerId,
  guestName: customers.name,
  roomNumber: rooms.number,
  roomTypeName: roomTypes.name,
  ota: channelBookings.ota,
};

export const selectListed = (tx: Tx) =>
  tx
    .select(listedColumns)
    .from(reservations)
    .innerJoin(roomTypes, eq(roomTypes.id, reservations.roomTypeId))
    .leftJoin(rooms, eq(rooms.id, reservations.roomId))
    .leftJoin(booker, eq(booker.customerId, reservations.customerId))
    .leftJoin(
      reservationGuests,
      and(
        eq(reservationGuests.reservationId, reservations.id),
        eq(reservationGuests.isPrimary, true),
      ),
    )
    .leftJoin(customers, eq(customers.customerId, reservationGuests.customerId))
    .leftJoin(channelBookings, eq(channelBookings.id, reservations.channelBookingId));

export const listedReservation = async (tx: Tx, id: string) =>
  found((await selectListed(tx).where(eq(reservations.id, id)))[0], 'reservation');

/** Locks a reservation; given a property, one at another property is `NOT_FOUND`. */
export const lockReservation = async (tx: Tx, id: string, propertyId?: string) =>
  found(
    (
      await tx
        .select(columns)
        .from(reservations)
        .where(
          and(
            eq(reservations.id, id),
            propertyId === undefined ? undefined : eq(reservations.propertyId, propertyId),
          ),
        )
        .for('update')
    )[0],
    'reservation',
  );

export const keepsItsRoom = (reservation: Pick<ReservationRow, 'status' | 'heldUntil'>) =>
  reservation.status === 'confirmed' ||
  reservation.status === 'checked_in' ||
  (reservation.status === 'pending' &&
    reservation.heldUntil !== null &&
    reservation.heldUntil.getTime() > Date.now());

export const assertDates = (stay: { checkIn: string; checkOut: string }, today: string) => {
  if (stay.checkOut <= stay.checkIn)
    throw fail('CHECK_OUT_BEFORE_CHECK_IN', 'Check-out must be after check-in');

  if (stay.checkIn < today)
    throw fail('CHECK_IN_PAST', `Check-in can't be before today (${today})`, { today });

  if (daysBetween(stay.checkIn, stay.checkOut) > MAX_NIGHTS)
    throw fail('TOO_MANY_DAYS', `A stay is at most ${MAX_NIGHTS} nights`, { max: MAX_NIGHTS });
};

export const assertBefore = (
  reservation: Pick<ReservationRow, 'number' | 'status'>,
  statuses: ReservationRow['status'][],
) => {
  if (!statuses.includes(reservation.status)) {
    throw fail(
      'WRONG_STATUS',
      `Reservation ${reservation.number} is ${reservation.status.replace('_', ' ')}`,
      { status: reservation.status },
    );
  }
};

export const penaltyOf = (policy: CancellationTier[], daysUntil: number, total: number) => {
  const tier = policy
    .toSorted((a, b) => a.withinDays - b.withinDays)
    .find((candidate) => daysUntil <= candidate.withinDays);

  return tier ? Math.round((total * tier.penaltyPercent) / 100) : 0;
};

/** The reason stored when a guest cancels on the website and gives none. */
export const CANCELLED_ONLINE = 'Cancelled by the guest on the website';
