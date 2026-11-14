import { and, eq, getTableColumns, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { type CancellationTier, rooms, roomTypes } from '#/db/schema/property.ts';
import { guests, reservationGuests, reservations } from '#/db/schema/reservations.ts';
import { PriceSnapshot } from '../rates/quote.ts';
import { CancellationPolicy, conflict, found, invalid } from '../shared.ts';

const { orgId, idempotencyKey, ...columns } = getTableColumns(reservations);

export const reservationColumns = columns;

export type ReservationRow = Omit<typeof reservations.$inferSelect, 'orgId' | 'idempotencyKey'>;

export const Reservation = createSelectSchema(reservations, {
  price: PriceSnapshot,
  cancellationPolicy: CancellationPolicy,
}).omit({ orgId: true, idempotencyKey: true });

export const ReservationListed = Reservation.extend({
  guestName: z.string(),
  roomNumber: z.string().nullable(),
  roomTypeName: z.string(),
});

const listedColumns = {
  ...columns,
  guestName: sql<string>`coalesce(nullif(trim(${guests.firstName} || ' ' || ${guests.lastName}), ''), ${reservations.contactName})`,
  roomNumber: rooms.number,
  roomTypeName: roomTypes.name,
};

export const selectListed = (tx: Tx) =>
  tx
    .select(listedColumns)
    .from(reservations)
    .innerJoin(roomTypes, eq(roomTypes.id, reservations.roomTypeId))
    .leftJoin(rooms, eq(rooms.id, reservations.roomId))
    .leftJoin(
      reservationGuests,
      and(
        eq(reservationGuests.reservationId, reservations.id),
        eq(reservationGuests.isPrimary, true),
      ),
    )
    .leftJoin(guests, eq(guests.id, reservationGuests.guestId));

export const listedReservation = async (tx: Tx, id: string) =>
  found((await selectListed(tx).where(eq(reservations.id, id)))[0], 'No such reservation');

export const lockReservation = async (tx: Tx, id: string) =>
  found(
    (await tx.select(columns).from(reservations).where(eq(reservations.id, id)).for('update'))[0],
    'No such reservation',
  );

export const keepsItsRoom = (reservation: Pick<ReservationRow, 'status' | 'heldUntil'>) =>
  reservation.status === 'confirmed' ||
  reservation.status === 'checked_in' ||
  (reservation.status === 'pending' &&
    reservation.heldUntil !== null &&
    reservation.heldUntil.getTime() > Date.now());

export const assertDates = (stay: { checkIn: string; checkOut: string }, today: string) => {
  if (stay.checkOut <= stay.checkIn) throw invalid('Check-out must be after check-in');

  if (stay.checkIn < today) throw invalid(`Check-in can't be before today (${today})`);
};

export const assertBefore = (reservation: ReservationRow, statuses: ReservationRow['status'][]) => {
  if (!statuses.includes(reservation.status)) {
    throw conflict(`Reservation ${reservation.number} is ${reservation.status.replace('_', ' ')}`, {
      code: 'WRONG_STATUS',
      status: reservation.status,
    });
  }
};

export const penaltyOf = (policy: CancellationTier[], daysUntil: number, total: number) => {
  const tier = policy
    .toSorted((a, b) => a.withinDays - b.withinDays)
    .find((candidate) => daysUntil <= candidate.withinDays);

  return tier ? Math.round((total * tier.penaltyPercent) / 100) : 0;
};
