import type { PluginMember } from '@erxes/plugin-sdk';
import { and, desc, eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { folioPayments } from '#/db/schema/folios.ts';
import { inOrder } from '#/lib/sequence.ts';
import { folioOfReservation, paymentColumns } from '#/modules/folios/models/model.ts';
import { refundPayment, savePayment } from '#/modules/folios/services/record.ts';

interface Collected {
  reservationId: string;
  /** What the OTA keeps of the guest's money for this reservation. */
  amount: number;
  /** Names the payment, so a retried revision records it once. */
  key: string;
  reference: string;
  reason: string;
}

/**
 * Makes the OTA's payments on a reservation's folio add up to what the OTA collected for it.
 * It records what is missing, or refunds the newest payments down to the amount.
 */
export const settleOta = async (tx: Tx, member: PluginMember, collected: Collected) => {
  const folio = await folioOfReservation(tx, collected.reservationId);

  const payments = await tx
    .select(paymentColumns)
    .from(folioPayments)
    .where(
      and(
        eq(folioPayments.folioId, folio.id),
        eq(folioPayments.method, 'ota'),
        eq(folioPayments.status, 'paid'),
      ),
    )
    .orderBy(desc(folioPayments.createdAt), desc(folioPayments.id));

  const paid = payments.reduce((sum, p) => sum + p.paidAmount - p.refundedAmount, 0);

  if (collected.amount > paid) {
    await savePayment(tx, member, folio, {
      method: 'ota',
      amount: collected.amount - paid,
      reference: collected.reference,
      idempotencyKey: collected.key,
    });

    return;
  }

  let over = paid - collected.amount;

  await inOrder(payments, async (payment) => {
    const amount = Math.min(over, payment.paidAmount - payment.refundedAmount);

    if (amount <= 0) return;
    over -= amount;
    await refundPayment(tx, member, folio, payment, { amount, reason: collected.reason });
  });
};
