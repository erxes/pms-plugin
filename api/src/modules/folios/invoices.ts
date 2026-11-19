import type { Invoice, TaxBuyer } from '@erxes/core-contract';
import { randomUUID } from 'node:crypto';
import { enqueueJob } from '@erxes/plugin-sdk';
import { and, count, eq } from 'drizzle-orm';
import { core, VOID_INVOICES_JOB } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { folioPayments, folios } from '#/db/schema/folios.ts';
import { announcePayment } from './announce.ts';
import { balanceChanged, folioColumns, type FolioRow, lockFolio, paymentColumns } from './model.ts';
import { found } from '#/errors.ts';

// Core's gateway invoices on a folio: asking for one, keeping it, and following what core says of it.

export const INVOICE_REFERENCE = 'pms_folio';

export const pendingOf = (tx: Tx, folioId: string) =>
  tx
    .select({ invoiceId: folioPayments.invoiceId })
    .from(folioPayments)
    .where(
      and(
        eq(folioPayments.folioId, folioId),
        eq(folioPayments.method, 'invoice'),
        eq(folioPayments.status, 'pending'),
      ),
    );

/**
 * Asks for the folio's unpaid gateway invoices to be cancelled, once nothing is owed on it: the
 * folio closed, its reservation ended, or the guest paid another way. Core is called by the job,
 * after this transaction, so a QR code the guest still holds stops taking money.
 */
export const voidPendingInvoices = async (tx: Tx, orgId: string, folioId: string) => {
  if (!(await pendingOf(tx, folioId)).length) return;

  await enqueueJob(tx, {
    orgId,
    name: VOID_INVOICES_JOB,
    payload: { folioId },
    dedupeKey: `${VOID_INVOICES_JOB}:${folioId}:${randomUUID()}`,
  });
};

const reopen = async (tx: Tx, folio: FolioRow) =>
  found(
    (
      await tx
        .update(folios)
        .set({ status: 'open', closedAt: null, closedBy: null })
        .where(eq(folios.id, folio.id))
        .returning(folioColumns)
    )[0],
    'folio',
  );

export const syncInvoice = async (
  orgOf: string,
  invoice: Invoice,
  actorUserId: string | null = null,
) =>
  withOrg(orgOf, async (tx) => {
    const settled = invoice.status === 'paid' || invoice.status === 'refunded';

    const [before] = await tx
      .select({ refundedAmount: folioPayments.refundedAmount })
      .from(folioPayments)
      .where(eq(folioPayments.invoiceId, invoice.id));

    const [payment] = await tx
      .update(folioPayments)
      .set({
        status: invoice.status,
        paidAmount: settled ? (invoice.paidAmount ?? 0) : 0,
        refundedAmount: invoice.refundedAmount,
      })
      .where(eq(folioPayments.invoiceId, invoice.id))
      .returning(paymentColumns);

    if (!payment) return undefined;

    const closed = await lockFolio(tx, payment.folioId);

    // Money that lands on a closed folio reopens it, so what is owed back is seen and settled.
    const folio =
      closed.status === 'closed' && payment.paidAmount > payment.refundedAmount
        ? await reopen(tx, closed)
        : closed;

    const { balance } = await balanceChanged(tx, folio, {
      orgId: orgOf,
      reason: `Payment ${payment.status}`,
      actorUserId,
      dedupeKey: `payment:${payment.id}:${payment.status}:${payment.paidAmount}:${payment.refundedAmount}`,
    });

    // Paid in full: any other invoice asked for the same debt must stop taking money.
    if (payment.status === 'paid' && balance <= 0) await voidPendingInvoices(tx, orgOf, folio.id);

    await announcePayment(tx, folio, payment, {
      orgId: orgOf,
      receivedBy: null,
      refundedBy: actorUserId,
      refundedBefore: before?.refundedAmount ?? 0,
    });

    return payment;
  });

interface InvoiceAsked {
  amount: number;
  /** The same for a double press or a retry of one attempt (`invoiceKey`): core returns its invoice. */
  dedupeKey: string;
  expiresInMinutes?: number;
  taxBuyer?: TaxBuyer;
  taxReceipt?: boolean;
}

type InvoicedFolio = Pick<FolioRow, 'id' | 'number' | 'currency' | 'reservationId'>;

/**
 * The dedupe key of the next invoice for `amount` on a locked folio: its payments so far name
 * the attempt. Presses before the invoice is saved share it; once it is saved, or it ends,
 * the next request is a new attempt.
 */
export const invoiceKey = async (tx: Tx, folio: Pick<FolioRow, 'id'>, amount: number) => {
  const [made] = await tx
    .select({ payments: count() })
    .from(folioPayments)
    .where(eq(folioPayments.folioId, folio.id));

  return `${INVOICE_REFERENCE}:${folio.id}:${made?.payments ?? 0}:${amount}`;
};

/** A core invoice for `amount` on the folio. Call it outside any transaction. */
export const createFolioInvoice = (orgId: string, folio: InvoicedFolio, asked: InvoiceAsked) =>
  core.forOrg(orgId).payments.createInvoice({
    amount: asked.amount,
    currency: folio.currency,
    description: `Folio ${folio.number}`,
    referenceType: INVOICE_REFERENCE,
    referenceId: folio.id,
    dedupeKey: asked.dedupeKey,
    metadata: { folioId: folio.id, number: folio.number, reservationId: folio.reservationId },
    expiresInMinutes: asked.expiresInMinutes,
    taxBuyer: asked.taxBuyer,
    taxReceipt: asked.taxReceipt,
  });

/**
 * Keeps a core invoice as a pending payment on the folio until core says it is paid. Core
 * answers a repeated attempt with the same invoice, which is kept once.
 */
export const saveInvoice = async (
  tx: Tx,
  member: { orgId: string; userId: string },
  folioId: string,
  invoice: Pick<Invoice, 'id' | 'amount'>,
) => {
  await tx
    .insert(folioPayments)
    .values({
      orgId: member.orgId,
      folioId,
      method: 'invoice',
      invoiceId: invoice.id,
      amount: invoice.amount,
      createdBy: member.userId,
    })
    .onConflictDoNothing();

  const [saved] = await tx
    .select(paymentColumns)
    .from(folioPayments)
    .where(eq(folioPayments.invoiceId, invoice.id));

  return found(saved, 'payment');
};

/** What the payer sees of an invoice: how to pay it and until when. */
export const payable = (invoice: Pick<Invoice, 'expiresAt' | 'payment'>) => ({
  expiresAt: invoice.expiresAt,
  qrImage: invoice.payment.qrImage,
  shortUrl: invoice.payment.shortUrl,
  links: invoice.payment.links,
});
