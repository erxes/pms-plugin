import { eq } from 'drizzle-orm';
import { type Tx, withOrg } from '#/db/client.ts';
import { publishEvent, WEBSITE_ACTOR } from '#/db/outbox.ts';
import { folios } from '#/db/schema/folios.ts';
import { logger } from '#/runtime/logger.ts';
import { totalOf } from '#/modules/folios/services/balances.ts';
import { lockReservation } from '#/modules/reservations/models/model.ts';
import { confirmReservation, payloadOf, placeOf } from '#/modules/reservations/services/place.ts';
import { websiteMember } from '../middleware/site.ts';
import { isConflict } from '#/lib/errors.ts';
import { summary } from '#/manifest/summaries.ts';

/**
 * A website booking waits, pending, for its deposit. Once the folio has it, the
 * reservation is confirmed, if its room is still free. Otherwise it stays pending for staff.
 * Runs in the transaction that took the money: a gateway's payment or one staff recorded.
 */
export const confirmIfDepositPaid = async (tx: Tx, orgId: string, folioId: string) => {
  const [folio] = await tx
    .select({ reservationId: folios.reservationId })
    .from(folios)
    .where(eq(folios.id, folioId));

  if (!folio?.reservationId) return;

  const reservation = await lockReservation(tx, folio.reservationId);

  if (reservation.channel !== 'website' || reservation.status !== 'pending') return;

  if ((await totalOf(tx, folioId)).paid < reservation.depositAmount) return;

  try {
    await tx.transaction(async (inner) =>
      confirmReservation(inner, websiteMember(orgId), {
        reservation,
        place: await placeOf(inner, reservation),
      }),
    );
  } catch (error) {
    if (!isConflict(error)) throw error;

    logger.warn(
      { orgId, reservationId: reservation.id, reason: error.message },
      'Deposit paid, but the room is no longer free: the reservation stays pending',
    );
    await publishEvent(tx, {
      orgId,
      propertyId: reservation.propertyId,
      type: 'pms.reservation.unplaced',
      entityType: 'reservation',
      entityId: reservation.id,
      customerId: reservation.customerId,
      payload: payloadOf(reservation),
      summary: summary('Reservation {{number}}: deposit paid, but no room is free', {
        number: reservation.number,
      }),
      actorUserId: WEBSITE_ACTOR,
      dedupeKey: `unplaced:${reservation.id}`,
    });
  }
};

export const confirmPaidDeposit = (orgId: string, folioId: string) =>
  withOrg(orgId, (tx) => confirmIfDepositPaid(tx, orgId, folioId));
