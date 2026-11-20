import type { PluginMember } from '@erxes/plugin-sdk';
import type { Tx } from '#/db/client.ts';
import { daysBetween } from '#/lib/dates.ts';
import { reopened } from '../folios/invoices.ts';
import { balanceChanged, folioOfReservation, SYSTEM_SOURCES } from '../folios/model.ts';
import type { ReservationRow } from './model.ts';
import { feeForDropped, postFee } from './terms.ts';

interface Shortening {
  before: ReservationRow;
  after: ReservationRow;
  today: string;
  waive: boolean;
}

const nightsOf = (reservation: ReservationRow) =>
  daysBetween(reservation.checkIn, reservation.checkOut);

/**
 * Fewer nights on a confirmed reservation is a cancellation of the nights given up: they cost
 * what the booking's terms say for that day, as a fee on the folio. Returns the fee charged.
 */
export const chargeShortening = async (tx: Tx, member: PluginMember, change: Shortening) => {
  const { before, after, today } = change;

  if (before.status !== 'confirmed' || nightsOf(after) >= nightsOf(before)) return 0;

  const { fee } = feeForDropped(member, {
    reservation: before,
    value: before.totalAmount - after.totalAmount,
    daysUntil: daysBetween(today, before.checkIn),
    waive: change.waive,
    what: 'waive the fee for a shorter stay',
  });

  if (fee <= 0) return 0;

  const folio = await reopened(tx, await folioOfReservation(tx, after.id));

  await postFee(tx, member, folio, {
    amount: fee,
    label: 'Shortened stay fee',
    source: SYSTEM_SOURCES.shorteningFee,
    today,
  });
  await balanceChanged(tx, folio, {
    orgId: member.orgId,
    reason: 'Shortened stay fee',
    actorUserId: member.userId,
  });

  return fee;
};
