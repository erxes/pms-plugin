import type { PluginMember } from '@erxes/plugin-sdk';
import type { Tx } from '#/db/client.ts';
import { daysBetween } from '#/lib/dates.ts';
import { reopened } from '#/modules/folios/services/invoices.ts';
import { routed } from '#/modules/folios/services/routing.ts';
import { folioOfReservation, SYSTEM_SOURCES } from '#/modules/folios/models/model.ts';
import { balanceChanged } from '#/modules/folios/services/balances.ts';
import { shortened } from '#/modules/rates/utils/pricing.ts';
import type { ReservationRow } from '../models/model.ts';
import { feeForDropped, postFee } from './terms.ts';
import { folioReason } from '#/manifest/summaries.ts';

interface Shortening {
  before: ReservationRow;
  after: ReservationRow;
  today: string;
  waive: boolean;
}

const nightsOf = (reservation: ReservationRow) =>
  daysBetween(reservation.checkIn, reservation.checkOut);

/**
 * What the nights given up were worth at the price agreed at booking, whatever the reservation
 * costs now. Dates that moved leave more old nights outside the new stay than were given up, so
 * only that share of them counts.
 */
const valueDropped = (before: ReservationRow, after: ReservationRow) => {
  const kept = shortened(before.price, after.checkOut, after.checkIn);
  const outside = before.price.nights.length - kept.nights.length;
  const dropped = nightsOf(before) - nightsOf(after);

  return outside > 0
    ? Math.round(((before.price.total - kept.total) * Math.min(dropped, outside)) / outside)
    : 0;
};

/**
 * Fewer nights on a confirmed reservation is a cancellation of the nights given up: they cost
 * what the booking's terms say for that day, as a fee on the folio. Returns the fee charged.
 */
export const chargeShortening = async (tx: Tx, member: PluginMember, change: Shortening) => {
  const { before, after, today } = change;

  if (before.status !== 'confirmed' || nightsOf(after) >= nightsOf(before)) return 0;

  const { fee } = await feeForDropped(tx, member, {
    reservation: before,
    value: valueDropped(before, after),
    daysUntil: daysBetween(today, before.checkIn),
    waive: change.waive,
    what: 'waive the fee for a shorter stay',
  });

  if (fee <= 0) return 0;

  const folio = await reopened(
    tx,
    await routed(tx, await folioOfReservation(tx, after.id), 'extra'),
  );

  await postFee(tx, member, folio, {
    amount: fee,
    label: 'Shortened stay fee',
    source: SYSTEM_SOURCES.shorteningFee,
    today,
  });
  await balanceChanged(tx, folio, {
    orgId: member.orgId,
    reason: folioReason('Shortened stay fee', {}),
    actorUserId: member.userId,
  });

  return fee;
};
