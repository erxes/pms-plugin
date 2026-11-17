import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent, recordAudit } from '#/db/outbox.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { daysBetween } from '#/lib/dates.ts';
import { needs, writes } from '#/orpc.ts';
import {
  balanceChanged,
  closeIfSettled,
  folioOfReservation,
  postItems,
  SYSTEM_SOURCES,
} from '../folios/model.ts';
import { loadProperty, rulesFor } from '../properties/properties.ts';
import { Id, Short } from '../shared.ts';
import {
  assertBefore,
  lockReservation,
  penaltyOf,
  Reservation,
  reservationColumns,
  type ReservationRow,
} from './model.ts';
import { confirmReservation, payloadOf, placeOf } from './place.ts';
import { fail, found } from '#/errors.ts';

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

const end = async (tx: Tx, member: PluginMember, ending: Ending) => {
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
  const folio = await folioOfReservation(tx, ended.id);

  if (fee > 0) {
    await postItems(tx, member, folio, [
      {
        kind: 'fee',
        description: ending.feeLabel,
        sourceType: ending.feeSource,
        serviceDate: ending.today,
        unitPrice: fee,
        amount: fee,
      },
    ]);
  }

  const totals = await balanceChanged(tx, folio, {
    orgId: member.orgId,
    reason: ending.feeLabel,
    actorUserId: member.userId,
  });

  await closeIfSettled(tx, member, folio);
  await publishEvent(tx, {
    orgId: member.orgId,
    type: ending.type,
    entityType: 'reservation',
    entityId: ended.id,
    customerId: ended.customerId,
    payload: {
      ...payloadOf(ended),
      reason: ending.reason,
      fee,
      refundDue: Math.max(-totals.balance, 0),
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

const confirm = writes(PERMISSIONS.reservationConfirm)
  .input(z.object({ id: Id }))
  .output(Reservation)
  .handler(async ({ input, context: { tx, member } }) => {
    const reservation = await lockReservation(tx, input.id);
    const place = await placeOf(tx, reservation);

    return confirmReservation(tx, member, { reservation, place });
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
  const { today } = await rulesFor(tx, member, property);

  const due =
    reservation.status === 'confirmed'
      ? penaltyOf(
          reservation.cancellationPolicy,
          daysBetween(today, reservation.checkIn),
          reservation.totalAmount,
        )
      : 0;

  if (input.waiveFee && due > 0) {
    needs(member, PERMISSIONS.priceOverride, 'waive the cancellation fee');
  }

  return end(tx, member, {
    reservation,
    status: 'cancelled',
    type: 'pms.reservation.cancelled',
    reason: input.reason,
    fee: input.waiveFee ? 0 : due,
    feeLabel: 'Cancellation fee',
    feeSource: SYSTEM_SOURCES.cancellationFee,
    today,
  });
};

const cancel = writes(PERMISSIONS.reservationCancel)
  .input(Cancelling)
  .output(Reservation)
  .handler(({ input, context: { tx, member } }) => cancelReservation(tx, member, input));

const noShow = writes(PERMISSIONS.reservationCancel)
  .input(z.object({ id: Id, waiveFee: z.boolean().default(false) }))
  .output(Reservation)
  .handler(async ({ input, context: { tx, member } }) => {
    const reservation = await lockReservation(tx, input.id);

    assertBefore(reservation, ['confirmed']);

    const property = await loadProperty(tx, reservation.propertyId);
    const rules = await rulesFor(tx, member, property);

    if (rules.today < reservation.checkIn) {
      throw fail(
        'NOT_ARRIVED',
        `${reservation.number} arrives on ${reservation.checkIn}: cancel it instead`,
        { checkIn: reservation.checkIn },
      );
    }

    const first = reservation.price.nights[0];

    const firstNight = first
      ? reservation.price.taxIncluded
        ? first.price
        : first.price + first.tax
      : 0;

    const fees = { none: 0, first_night: firstNight, full: reservation.totalAmount };
    const due = fees[rules.noShowCharge];

    if (input.waiveFee && due > 0)
      needs(member, PERMISSIONS.priceOverride, 'waive the no-show fee');

    return end(tx, member, {
      reservation,
      status: 'no_show',
      type: 'pms.reservation.no_show',
      reason: 'The guest did not arrive',
      fee: input.waiveFee ? 0 : due,
      feeLabel: 'No-show fee',
      feeSource: SYSTEM_SOURCES.noShowFee,
      today: rules.today,
    });
  });

export const lifecycleProcedures = { confirm, cancel, noShow };
