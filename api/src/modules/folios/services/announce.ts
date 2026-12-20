import type { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import type { FolioPayment, FolioRow } from '../models/model.ts';
import { summary } from '#/manifest/summaries.ts';

type PaymentRow = z.infer<typeof FolioPayment>;

export const announcePayment = async (
  tx: Tx,
  folio: FolioRow,
  payment: PaymentRow,
  change: {
    orgId: string;
    receivedBy: string | null;
    refundedBy: string | null;
    refundedBefore: number;
  },
) => {
  const base = {
    orgId: change.orgId,
    propertyId: folio.propertyId,
    entityType: 'folio' as const,
    entityId: folio.id,
  };

  const payload = {
    paymentId: payment.id,
    folioId: folio.id,
    reservationId: folio.reservationId,
    method: payment.method,
    amount: payment.paidAmount,
    currency: folio.currency,
  };

  if (payment.status === 'paid' && payment.refundedAmount === 0) {
    await publishEvent(tx, {
      ...base,
      type: 'pms.folio.payment_received',
      actorUserId: change.receivedBy,
      payload,
      summary: summary('Payment received on folio {{folio}}', { folio: folio.number }),
      dedupeKey: `payment:${payment.id}:paid`,
    });
  }

  if (payment.refundedAmount > change.refundedBefore) {
    await publishEvent(tx, {
      ...base,
      type: 'pms.folio.payment_refunded',
      actorUserId: change.refundedBy,
      payload: { ...payload, refunded: payment.refundedAmount - change.refundedBefore },
      summary: summary('Payment refunded on folio {{folio}}', { folio: folio.number }),
      dedupeKey: `payment:${payment.id}:refunded:${payment.refundedAmount}`,
    });
  }
};
