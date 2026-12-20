import type { Tx } from '#/db/client.ts';
import { inOrder } from '#/lib/sequence.ts';
import { cancelWithFee } from '#/modules/reservations/procedures/lifecycle.ts';
import { cancelledOn } from '#/modules/reservations/rules/cancelled.ts';
import { type Held, otaOf, type Sale } from './booked.ts';
import { settleOta } from './prepaid.ts';

/** Splits a fee over reservations by their totals, the remainder on the last one. */
const sharesOf = (fee: number, totals: number[]) => {
  const sum = totals.reduce((all, total) => all + total, 0);
  let left = fee;

  return totals.map((total, index) => {
    if (index === totals.length - 1) return left;

    const share = Math.floor(sum ? (fee * total) / sum : fee / totals.length);

    left -= share;

    return share;
  });
};

/**
 * Cancels a reservation on the OTA's terms: the fee it charged, nothing else. When the OTA took
 * the guest's money it keeps the fee and refunds the rest, so the folio's OTA payment drops to it.
 */
export const cancelRoom = async (tx: Tx, sale: Sale, held: Held, fee: number) => {
  if (held.status === 'cancelled') return;

  const reason = cancelledOn(otaOf(sale.booking));

  if (sale.booking.prepaid) {
    await settleOta(tx, sale.member, {
      reservationId: held.id,
      amount: fee,
      key: `${sale.booking.revisionId}:${held.id}`,
      reference: sale.booking.otaReference,
      reason,
    });
  }

  await cancelWithFee(tx, sale.member, { id: held.id, reason, fee });
};

/** Cancels every reservation of a cancelled booking, its fee split between them. */
export const cancelBooking = async (tx: Tx, sale: Sale, held: Held[]) => {
  const open = held.filter((reservation) => reservation.status !== 'cancelled');

  const shares = sharesOf(
    sale.booking.cancellationFee,
    open.map((reservation) => reservation.totalAmount),
  );

  await inOrder(open, (reservation, index) =>
    cancelRoom(tx, sale, reservation, shares[index] ?? 0),
  );
};
