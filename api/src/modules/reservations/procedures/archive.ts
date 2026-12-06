import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { todayIn } from '#/lib/dates.ts';
import { fail, found } from '#/lib/errors.ts';
import { Id } from '#/lib/validation.ts';
import { writes } from '#/orpc.ts';
import { ofRecord, Within } from '#/modules/access/scope.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import {
  lockReservation,
  Reservation,
  reservationColumns,
  type ReservationRow,
} from '../models/model.ts';
import { FINISHED } from '../services/imported.ts';

/** Finished, or still pending or confirmed after its check-out day passed. */
const archivable = (reservation: ReservationRow, today: string) =>
  FINISHED.has(reservation.status) ||
  ((reservation.status === 'pending' || reservation.status === 'confirmed') &&
    reservation.checkOut < today);

const setArchived = async (
  tx: Tx,
  member: PluginMember,
  reservation: ReservationRow,
  archivedAt: Date | null,
) => {
  const [saved] = await tx
    .update(reservations)
    .set({ archivedAt })
    .where(eq(reservations.id, reservation.id))
    .returning(reservationColumns);

  await recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: archivedAt ? 'pms.reservation.archived' : 'pms.reservation.restored',
    targetType: 'reservation',
    targetId: reservation.id,
    targetLabel: reservation.number,
  });

  return found(saved, 'reservation');
};

const archive = writes(PERMISSIONS.reservationManage)
  .use(ofRecord('reservation'))
  .route({
    summary:
      'Archive a finished reservation, or a pending or confirmed one whose check-out has passed, to hide it from lists',
  })
  .input(Within.extend({ id: Id }))
  .output(Reservation)
  .handler(async ({ input, context: { tx, member } }) => {
    const reservation = await lockReservation(tx, input.id);

    if (reservation.archivedAt) return reservation;

    const property = await loadProperty(tx, reservation.propertyId);

    if (!archivable(reservation, todayIn(property.timezone))) {
      throw fail('NOT_FINISHED', `${reservation.number} has not ended yet`, {
        status: reservation.status,
        checkOut: reservation.checkOut,
      });
    }

    return setArchived(tx, member, reservation, new Date());
  });

const restore = writes(PERMISSIONS.reservationManage)
  .use(ofRecord('reservation'))
  .route({ summary: 'Bring an archived reservation back to the lists' })
  .input(Within.extend({ id: Id }))
  .output(Reservation)
  .handler(async ({ input, context: { tx, member } }) => {
    const reservation = await lockReservation(tx, input.id);

    if (!reservation.archivedAt) return reservation;

    return setArchived(tx, member, reservation, null);
  });

export const archiveProcedures = { archive, restore };
