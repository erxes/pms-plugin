import { assertWithinLimit } from '#/modules/approvals/services/gate.ts';
import type { PluginMember } from '@erxes/plugin-sdk';
import type { Actor } from '#/lib/actors.ts';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { needs } from '#/orpc.ts';
import { type FolioRow, postItems, type SYSTEM_SOURCES } from '#/modules/folios/models/model.ts';
import { penaltyOf, type ReservationRow } from '../models/model.ts';

type FeeSource = (typeof SYSTEM_SOURCES)[
  | 'cancellationFee'
  | 'noShowFee'
  | 'earlyDepartureFee'
  | 'shorteningFee'];

export interface Fee {
  amount: number;
  label: string;
  source: FeeSource;
  today: string;
}

/** One fee line on the folio; nothing when the fee is zero. */
export const postFee = async (tx: Tx, member: Actor, folio: FolioRow, fee: Fee) => {
  if (fee.amount <= 0) return;

  await postItems(tx, member, folio, [
    {
      kind: 'fee',
      description: fee.label,
      sourceType: fee.source,
      serviceDate: fee.today,
      unitPrice: fee.amount,
      amount: fee.amount,
    },
  ]);
};

interface Dropped {
  reservation: ReservationRow;
  /** What the nights given up were worth. */
  value: number;
  /** Days left until the arrival; zero once the guest is in house. */
  daysUntil: number;
  waive: boolean;
  what: string;
}

/**
 * What giving up booked nights costs, by the terms agreed at booking: the share of their value
 * that cancelling on that day would cost. Only a member who may override prices waives it.
 */
export const feeForDropped = async (tx: Tx, member: PluginMember, dropped: Dropped) => {
  const due = penaltyOf(
    dropped.reservation.cancellationPolicy,
    Math.max(dropped.daysUntil, 0),
    Math.max(dropped.value, 0),
  );

  if (dropped.waive && due > 0) {
    needs(member, PERMISSIONS.priceOverride, dropped.what);
    await assertWithinLimit(tx, dropped.reservation.propertyId, due);
  }

  return { due, fee: dropped.waive ? 0 : due, waived: dropped.waive ? due : 0 };
};
