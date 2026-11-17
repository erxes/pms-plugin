import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { publishEvent, WEBSITE_ACTOR } from '#/db/outbox.ts';
import { folios } from '#/db/schema/folios.ts';
import { logger } from '#/logger.ts';
import { totalOf } from '../folios/model.ts';
import { lockReservation } from '../reservations/model.ts';
import { confirmReservation, payloadOf, placeOf } from '../reservations/place.ts';
import { websiteMember } from './site.ts';

/**
 * A website booking waits, pending, for its deposit. Once the folio has it, the
 * reservation is confirmed, if its room is still free. Otherwise it stays pending for staff.
 */
export const confirmPaidDeposit = (orgId: string, folioId: string) =>
  withOrg(orgId, async (tx) => {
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
      if (!(error instanceof ORPCError) || error.code !== 'CONFLICT') throw error;

      logger.warn(
        { orgId, reservationId: reservation.id, reason: error.message },
        'Deposit paid, but the room is no longer free: the reservation stays pending',
      );
      await publishEvent(tx, {
        orgId,
        type: 'pms.reservation.unplaced',
        entityType: 'reservation',
        entityId: reservation.id,
        customerId: reservation.customerId,
        payload: payloadOf(reservation),
        summary: `Reservation ${reservation.number}: deposit paid, but no room is free`,
        actorUserId: WEBSITE_ACTOR,
        dedupeKey: `unplaced:${reservation.id}`,
      });
    }
  });
