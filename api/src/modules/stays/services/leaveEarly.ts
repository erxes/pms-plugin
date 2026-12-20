import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { fail, found } from '#/lib/errors.ts';
import { inOrder } from '#/lib/sequence.ts';
import { recordAudit } from '#/db/outbox.ts';
import { reservations } from '#/db/schema/reservations.ts';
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
import { earlyDepartureDay } from '../rules/departure.ts';
import { folioReason } from '#/manifest/summaries.ts';

interface Leaving {
  reservation: ReservationRow;
  folio: FolioRow;
  bills: FolioRow[];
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
  const departure = earlyDepartureDay(reservation, today);

  if (departure === null) return STAYED;

  const price = shortened(reservation.price, departure);

  const { due, fee, waived } = await feeForDropped(tx, member, {
    reservation,
    value: reservation.price.total - price.total,
    daysUntil: 0,
    waive: leaving.waiveFee,
    what: 'waive the early departure fee',
  });

  const unused = await roomNightsFrom(tx, reservation.id, departure);
  const discounts = await discountLines(tx, reservation.id, leaving.folio.id);
  const reason = `Left on ${today}, before ${reservation.checkOut}`;

  const lines = [...unused, ...discounts];
  const changed = new Set(lines.map((line) => line.folioId));

  if (fee > 0) changed.add(leaving.folio.id);
  const bills = new Map<string, FolioRow>();
  await inOrder(changed, async (id) => {
    const bill = leaving.bills.find((locked) => locked.id === id);

    if (!bill) throw fail('NOT_MOVABLE', 'A charge moved during check-out. Retry the departure.');
    bills.set(id, await reopened(tx, bill));
  });

  await voidItems(tx, member, { itemIds: lines.map((item) => item.id), reason });
  const [discount] = discounts;

  if (discount) {
    await postItems(
      tx,
      member,
      found(bills.get(discount.folioId), 'folio'),
      discountCharge(reservation.id, price),
    );
  }

  await postFee(tx, member, bills.get(leaving.folio.id) ?? leaving.folio, {
    amount: fee,
    label: 'Early departure fee',
    source: SYSTEM_SOURCES.earlyDepartureFee,
    today,
  });
  await tx
    .update(reservations)
    .set({ checkOut: departure, price, totalAmount: price.total })
    .where(eq(reservations.id, reservation.id));
  await inOrder(bills.values(), (bill) =>
    balanceChanged(tx, bill, {
      orgId: member.orgId,
      reason: folioReason('Left on {{date}}, before {{checkOut}}', {
        date: today,
        checkOut: reservation.checkOut,
      }),
      actorUserId: member.userId,
    }),
  );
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
