import { assertWithinLimit } from '#/modules/approvals/services/gate.ts';
import type { PluginMember } from '@erxes/plugin-sdk';
import type { Actor } from '#/lib/actors.ts';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent, recordAudit } from '#/db/outbox.ts';
import type { NO_SHOW_CHARGES } from '#/db/schema/property.ts';
import { ratePlans } from '#/db/schema/rates.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { daysBetween } from '#/lib/dates.ts';
import { needs, writes } from '#/orpc.ts';
import { ofRecord, Within } from '#/modules/access/scope.ts';
import { inOrder } from '#/lib/sequence.ts';
import { lockFolio, folioOfReservation, SYSTEM_SOURCES } from '#/modules/folios/models/model.ts';
import { routed, stayFolios } from '#/modules/folios/services/routing.ts';
import { balanceChanged, closeIfSettled, totalOf } from '#/modules/folios/services/balances.ts';
import { loadProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import { Id, Short } from '#/lib/validation.ts';
import {
  assertBefore,
  lockReservation,
  penaltyOf,
  Reservation,
  reservationColumns,
  type ReservationRow,
} from '../models/model.ts';
import { confirmReservation, payloadOf, placeOf } from '../services/place.ts';
import { voidPendingInvoices } from '#/modules/folios/services/invoices.ts';
import { postFee } from '../services/terms.ts';
import { fail, found } from '#/lib/errors.ts';

interface Ending {
  reservation: ReservationRow;
  status: 'cancelled' | 'no_show';
  type: 'pms.reservation.cancelled' | 'pms.reservation.no_show';
  reason: string;
  fee: number;
  feeLabel: string;
  feeSource: (typeof SYSTEM_SOURCES)['cancellationFee' | 'noShowFee'];
  today: string;
}

const end = async (tx: Tx, member: Actor, ending: Ending) => {
  const { reservation, fee } = ending;

  const [saved] = await tx
    .update(reservations)
    .set({
      status: ending.status,
      cancelledAt: new Date(),
      cancelReason: ending.reason,
      heldUntil: null,
    })
    .where(eq(reservations.id, reservation.id))
    .returning(reservationColumns);

  const ended = found(saved, 'reservation');
  const folio = await routed(tx, await folioOfReservation(tx, ended.id), 'extra');

  await postFee(tx, member, folio, {
    amount: fee,
    label: ending.feeLabel,
    source: ending.feeSource,
    today: ending.today,
  });

  await balanceChanged(tx, folio, {
    orgId: member.orgId,
    reason: ending.feeLabel,
    actorUserId: member.userId,
  });

  let refundDue = 0;
  await inOrder(await stayFolios(tx, ended.id), async ({ id }) => {
    const bill = await lockFolio(tx, id);
    refundDue += Math.max(-(await totalOf(tx, id)).balance, 0);
    await closeIfSettled(tx, bill, member.userId);
    await voidPendingInvoices(tx, member.orgId, id);
  });
  await publishEvent(tx, {
    orgId: member.orgId,
    propertyId: ended.propertyId,
    type: ending.type,
    entityType: 'reservation',
    entityId: ended.id,
    customerId: ended.customerId,
    payload: {
      ...payloadOf(ended),
      reason: ending.reason,
      fee,
      refundDue,
    },
    summary: `Reservation ${ended.number} ${ending.status === 'cancelled' ? 'cancelled' : 'did not arrive'}: ${ending.reason}`,
    actorUserId: member.userId,
  });
  await recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: ending.type,
    targetType: 'reservation',
    targetId: ended.id,
    targetLabel: ended.number,
    changes: { from: reservation.status, reason: ending.reason, fee },
  });

  return ended;
};

export const confirmHeld = async (tx: Tx, member: PluginMember, reservation: ReservationRow) => {
  const place = await placeOf(tx, reservation);

  const property = await loadProperty(tx, reservation.propertyId);
  const { today } = await rulesFor(tx, property);

  if (reservation.checkOut <= today) {
    throw fail('TOO_LATE', `${reservation.number} ended on ${reservation.checkOut}`, {
      checkOut: reservation.checkOut,
    });
  }

  return confirmReservation(tx, member, { reservation, place });
};

const confirm = writes(PERMISSIONS.reservationConfirm)
  .use(ofRecord('reservation'))
  .route({
    summary:
      'Confirm a pending reservation so it keeps its room; refused once its check-out date has passed',
  })
  .input(Within.extend({ id: Id }))
  .output(Reservation)
  .handler(async ({ input, context: { tx, member } }) => {
    const reservation = await lockReservation(tx, input.id);

    return confirmHeld(tx, member, reservation);
  });

type NoShowCharge = (typeof NO_SHOW_CHARGES)[number];

/**
 * What a guest who never came owes: by the rule of the reservation's rate plan, or by the
 * property's (`propertyCharge`) when the plan sets none.
 */
export const noShowFee = async (
  tx: Tx,
  reservation: ReservationRow,
  propertyCharge: NoShowCharge,
) => {
  const [plan] = await tx
    .select({ noShowCharge: ratePlans.noShowCharge })
    .from(ratePlans)
    .where(eq(ratePlans.id, reservation.ratePlanId));

  const first = reservation.price.nights[0];

  const firstNight = first
    ? reservation.price.taxIncluded
      ? first.price
      : first.price + first.tax
    : 0;

  return { none: 0, first_night: firstNight, full: reservation.totalAmount }[
    plan?.noShowCharge ?? propertyCharge
  ];
};

/** Ends a confirmed reservation whose guest never came, its fee charged on `today`. */
export const markNoShow = (
  tx: Tx,
  member: Actor,
  reservation: ReservationRow,
  { fee, today }: { fee: number; today: string },
) =>
  end(tx, member, {
    reservation,
    status: 'no_show',
    type: 'pms.reservation.no_show',
    reason: 'The guest did not arrive',
    fee,
    feeLabel: 'No-show fee',
    feeSource: SYSTEM_SOURCES.noShowFee,
    today,
  });

const cancelled = (
  tx: Tx,
  member: PluginMember,
  reservation: ReservationRow,
  { reason, fee, today }: { reason: string; fee: number; today: string },
) =>
  end(tx, member, {
    reservation,
    status: 'cancelled',
    type: 'pms.reservation.cancelled',
    reason,
    fee,
    feeLabel: 'Cancellation fee',
    feeSource: SYSTEM_SOURCES.cancellationFee,
    today,
  });

const Cancelling = z.object({ id: Id, reason: Short.min(1), waiveFee: z.boolean().default(false) });

export const cancelReservation = async (
  tx: Tx,
  member: PluginMember,
  input: z.infer<typeof Cancelling>,
) => {
  const reservation = await lockReservation(tx, input.id);

  assertBefore(reservation, ['pending', 'confirmed']);

  const property = await loadProperty(tx, reservation.propertyId);
  const { today, noShowCharge } = await rulesFor(tx, property);

  const penalty =
    reservation.status === 'confirmed'
      ? penaltyOf(
          reservation.cancellationPolicy,
          daysBetween(today, reservation.checkIn),
          reservation.totalAmount,
        )
      : 0;

  // Once the arrival day has passed, cancelling costs no less than not arriving does.
  const due =
    reservation.status === 'confirmed' && today > reservation.checkIn
      ? Math.max(penalty, await noShowFee(tx, reservation, noShowCharge))
      : penalty;

  if (input.waiveFee && due > 0) {
    needs(member, PERMISSIONS.priceOverride, 'waive the cancellation fee');
    await assertWithinLimit(tx, reservation.propertyId, due);
  }

  return cancelled(tx, member, reservation, {
    reason: input.reason,
    fee: input.waiveFee ? 0 : due,
    today,
  });
};

/**
 * Cancels on another system's terms: an OTA cancels a booking it sold and says what the guest
 * still owes, so its fee is posted instead of the one the hotel's policy would give.
 */
export const cancelWithFee = async (
  tx: Tx,
  member: PluginMember,
  input: { id: string; reason: string; fee: number },
) => {
  const reservation = await lockReservation(tx, input.id);

  assertBefore(reservation, ['pending', 'confirmed']);

  const property = await loadProperty(tx, reservation.propertyId);
  const { today } = await rulesFor(tx, property);

  return cancelled(tx, member, reservation, { reason: input.reason, fee: input.fee, today });
};

const cancel = writes(PERMISSIONS.reservationCancel)
  .use(ofRecord('reservation'))
  .route({
    summary:
      'Cancel a pending or confirmed reservation for good; posts its cancellation fee to the folio unless waived',
  })
  .input(Cancelling.extend(Within.shape))
  .output(Reservation)
  .handler(({ input: { propertyId: _property, ...input }, context: { tx, member } }) =>
    cancelReservation(tx, member, input),
  );

const noShow = writes(PERMISSIONS.reservationCancel)
  .use(ofRecord('reservation'))
  .route({
    summary:
      'Mark a confirmed reservation a no-show from its arrival day and post the no-show fee unless waived',
  })
  .input(Within.extend({ id: Id, waiveFee: z.boolean().default(false) }))
  .output(Reservation)
  .handler(async ({ input, context: { tx, member } }) => {
    const reservation = await lockReservation(tx, input.id);

    assertBefore(reservation, ['confirmed']);

    const property = await loadProperty(tx, reservation.propertyId);
    const rules = await rulesFor(tx, property);

    if (rules.today < reservation.checkIn) {
      throw fail(
        'NOT_ARRIVED',
        `${reservation.number} arrives on ${reservation.checkIn}: cancel it instead`,
        { checkIn: reservation.checkIn },
      );
    }

    const due = await noShowFee(tx, reservation, rules.noShowCharge);

    if (input.waiveFee && due > 0) {
      needs(member, PERMISSIONS.priceOverride, 'waive the no-show fee');
      await assertWithinLimit(tx, reservation.propertyId, due);
    }

    return markNoShow(tx, member, reservation, {
      fee: input.waiveFee ? 0 : due,
      today: rules.today,
    });
  });

export const lifecycleProcedures = { confirm, cancel, noShow };
