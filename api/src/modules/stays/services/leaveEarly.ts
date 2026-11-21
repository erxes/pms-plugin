import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { addDays } from '#/lib/dates.ts';
import { reopened } from '#/modules/folios/services/invoices.ts';
import {
  discountCharge,
  discountLines,
  postItems,
  roomNightsFrom,
  SYSTEM_SOURCES,
  voidItems,
} from '#/modules/folios/models/model.ts';
import type { FolioRow } from '#/modules/folios/models/model.ts';
import { balanceChanged } from '#/modules/folios/services/balances.ts';
import { shortened } from '#/modules/rates/utils/pricing.ts';
import type { ReservationRow } from '#/modules/reservations/models/model.ts';
import { feeForDropped, postFee } from '#/modules/reservations/services/terms.ts';

interface Leaving {
  reservation: ReservationRow;
  folio: FolioRow;
  today: string;
  waiveFee: boolean;
}

const STAYED = { fee: 0, waived: 0 };

/**
 * A guest who leaves before the booked day always goes, and the room is free from that day. The
 * nights not stayed come off the folio; what they still cost is the booking's own cancellation
 * terms, posted as one fee line.
 */
export const leaveEarly = async (tx: Tx, member: PluginMember, leaving: Leaving) => {
  const { reservation, today } = leaving;
  const firstMorning = addDays(reservation.checkIn, 1);
  const departure = today > firstMorning ? today : firstMorning;

  if (departure >= reservation.checkOut) return STAYED;

  const price = shortened(reservation.price, departure);

  const { due, fee, waived } = feeForDropped(member, {
    reservation,
    value: reservation.price.total - price.total,
    daysUntil: 0,
    waive: leaving.waiveFee,
    what: 'waive the early departure fee',
  });

  const unused = await roomNightsFrom(tx, reservation.id, departure);
  const discounts = await discountLines(tx, reservation.id, leaving.folio.id);
  const reason = `Left on ${today}, before ${reservation.checkOut}`;

  // Nights come off a folio closed during the stay too: it opens again, so the refund is seen.
  const folio =
    unused.length || discounts.length || fee > 0
      ? await reopened(tx, leaving.folio)
      : leaving.folio;

  await voidItems(tx, member, {
    itemIds: [...unused, ...discounts].map((item) => item.id),
    reason,
  });

  if (discounts.length) await postItems(tx, member, folio, discountCharge(reservation.id, price));

  await postFee(tx, member, folio, {
    amount: fee,
    label: 'Early departure fee',
    source: SYSTEM_SOURCES.earlyDepartureFee,
    today,
  });
  await tx
    .update(reservations)
    .set({ checkOut: departure, price, totalAmount: price.total })
    .where(eq(reservations.id, reservation.id));
  await balanceChanged(tx, folio, { orgId: member.orgId, reason, actorUserId: member.userId });
  await recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: 'pms.stay.left_early',
    targetType: 'reservation',
    targetId: reservation.id,
    targetLabel: reservation.number,
    changes: { from: reservation.checkOut, to: departure, feeDue: due, fee, waived },
  });

  return { fee, waived };
};
