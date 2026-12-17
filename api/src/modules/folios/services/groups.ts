import { and, eq, inArray } from 'drizzle-orm';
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

export const groupStillStaying = async (tx: Tx, folio: FolioRow) => {
  if (!folio.groupId) return false;

  const [room] = await tx
    .select({ id: reservations.id })
    .from(reservations)
    .where(
      and(
        eq(reservations.propertyId, folio.propertyId),
        eq(reservations.groupId, folio.groupId),
        inArray(reservations.status, ['pending', 'confirmed', 'checked_in']),
      ),
    )
    .limit(1);

  return Boolean(room);
};

export const closeAfterPayment = async (tx: Tx, folio: FolioRow, closedBy: string | null) => {
  if (!folio.reservationId && !(await groupStillStaying(tx, folio))) {
    await closeIfSettled(tx, folio, closedBy);
  }
};
