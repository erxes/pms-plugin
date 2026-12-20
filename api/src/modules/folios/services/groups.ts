import { and, eq, inArray, ne } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { folios } from '#/db/schema/folios.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { folioColumns, folioOfReservation, type FolioRow } from '../models/model.ts';
import { closeIfSettled } from './balances.ts';
import { routed } from './routing.ts';

type Group = { propertyId: string; groupId: string | null };

/** None for bookings billed per room, including groups booked before master folios. */
export const masterFolioOf = async (tx: Tx, group: Group) => {
  if (!group.groupId) return null;

  return (
    (
      await tx
        .select(folioColumns)
        .from(folios)
        .where(and(eq(folios.propertyId, group.propertyId), eq(folios.groupId, group.groupId)))
        .for('update')
    )[0] ?? null
  );
};

/** Where a stay's room nights post: the group's master folio, or the folio routed to take them. */
export const roomFolioOf = async (tx: Tx, reservation: Group & { id: string }) => {
  const target = await routed(tx, await folioOfReservation(tx, reservation.id), 'room');

  return target.name !== null ? target : ((await masterFolioOf(tx, reservation)) ?? target);
};

/** A booking still to come or in house: its folios take more charges. */
const LIVE = ['pending', 'confirmed', 'checked_in'] as const;

/** Whether a group's booking other than the one `leaving` is still to come or in house. */
export const groupStillStaying = async (tx: Tx, folio: FolioRow, leaving?: string) => {
  if (!folio.groupId) return false;

  const [room] = await tx
    .select({ id: reservations.id })
    .from(reservations)
    .where(
      and(
        eq(reservations.propertyId, folio.propertyId),
        eq(reservations.groupId, folio.groupId),
        inArray(reservations.status, LIVE),
        leaving ? ne(reservations.id, leaving) : undefined,
      ),
    )
    .limit(1);

  return Boolean(room);
};

/** A stay's folio once its booking checked out, was cancelled or was a no-show. */
const stayEnded = async (tx: Tx, reservationId: string) => {
  const [live] = await tx
    .select({ id: reservations.id })
    .from(reservations)
    .where(and(eq(reservations.id, reservationId), inArray(reservations.status, LIVE)));

  return !live;
};

/**
 * After a payment or a refund, closes the folio once it is settled and takes no more charges: a
 * walk-in bill, a group's master folio once none of its rooms stays, or a stay's folio once the
 * stay ended with a balance that is now paid or paid back.
 */
export const closeIfFinished = async (tx: Tx, folio: FolioRow, closedBy: string | null) => {
  const finished = folio.reservationId
    ? await stayEnded(tx, folio.reservationId)
    : !(await groupStillStaying(tx, folio));

  if (finished) await closeIfSettled(tx, folio, closedBy);
};
