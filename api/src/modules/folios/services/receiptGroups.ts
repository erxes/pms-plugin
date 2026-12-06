import { eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { folioPayments, folios } from '#/db/schema/folios.ts';
import { IMPORTED_KEY } from '#/modules/reservations/services/imported.ts';
import type { FolioPaymentRow, FolioRow } from '../models/model.ts';

// A receipt group: the payments taken in one confirmation, which share one eBarimt receipt.

/** Core's recorded invoices for receipts; not `pms_folio`, so the invoice events pass them by. */
export const RECEIPT_REFERENCE = 'pms_folio_payment';

/** The desk's methods that get a receipt, by the method core records them under. */
const CORE_METHODS = { cash: 'cash', card: 'card', bank_transfer: 'transfer' } as const;

export type CoreMethod = (typeof CORE_METHODS)[keyof typeof CORE_METHODS];

export const coreMethodOf = (method: string): CoreMethod | null =>
  Object.entries(CORE_METHODS).find(([name]) => name === method)?.[1] ?? null;

/**
 * Money the hotel took itself, in tögrög, that it still holds, gets an eBarimt receipt. Payments
 * brought from an old system do not: it may have issued theirs, and a second tax receipt is worse
 * than none.
 */
export const receiptable = (
  payment: Pick<
    FolioPaymentRow,
    'method' | 'status' | 'paidAmount' | 'refundedAmount' | 'idempotencyKey'
  >,
  folio: Pick<FolioRow, 'currency'>,
) =>
  coreMethodOf(payment.method) !== null &&
  payment.status === 'paid' &&
  payment.paidAmount - payment.refundedAmount > 0 &&
  folio.currency === 'MNT' &&
  !payment.idempotencyKey?.startsWith(IMPORTED_KEY);

/** All the group's payments, receiptable or not any more, oldest first. */
export const rowsOf = (tx: Tx, receiptGroupId: string) =>
  tx
    .select({
      id: folioPayments.id,
      folioId: folioPayments.folioId,
      method: folioPayments.method,
      status: folioPayments.status,
      paidAmount: folioPayments.paidAmount,
      refundedAmount: folioPayments.refundedAmount,
      idempotencyKey: folioPayments.idempotencyKey,
      receiptRequestedAt: folioPayments.receiptRequestedAt,
      receiptInvoiceId: folioPayments.receiptInvoiceId,
      currency: folios.currency,
    })
    .from(folioPayments)
    .innerJoin(folios, eq(folios.id, folioPayments.folioId))
    .where(eq(folioPayments.receiptGroupId, receiptGroupId))
    .orderBy(folioPayments.createdAt, folioPayments.id);

export type GroupRow = Awaited<ReturnType<typeof rowsOf>>[number];
