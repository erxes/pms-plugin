import type { Invoice, TaxBuyer } from '@erxes/core-contract';
import { randomUUID } from 'node:crypto';
import { enqueueJob } from '@erxes/plugin-sdk';
import { and, count, eq } from 'drizzle-orm';
import { core, VOID_INVOICES_JOB } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { CORE_ACTOR } from '#/db/outbox.ts';
import { folioPayments, folios } from '#/db/schema/folios.ts';
import { logger } from '#/runtime/logger.ts';
import { closeIfFinished } from './groups.ts';
import { announcePayment } from './announce.ts';
import { folioColumns, type FolioRow, lockFolio, paymentColumns } from '../models/model.ts';
import { balanceChanged, totalOf } from './balances.ts';
import { found } from '#/lib/errors.ts';
import { countGatewayChange } from '#/modules/shifts/services/shifts.ts';
import { folioReason } from '#/manifest/summaries.ts';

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

/** A closed folio whose money is about to change is open again, so what is owed is seen. */
export const reopened = async (tx: Tx, folio: FolioRow) =>
  folio.status === 'closed'
    ? found(
        (
          await tx
            .update(folios)
            .set({ status: 'open', closedAt: null, closedBy: null })
            .where(eq(folios.id, folio.id))
            .returning(folioColumns)
        )[0],
        'folio',
      )
    : folio;

const SETTLED: Invoice['status'][] = ['paid', 'refunded'];

/**
 * The payment an invoice is kept as, with its folio locked first, as every change of a folio's
 * money does. An invoice core made for a folio that was never kept here (core answered, the
 * save did not happen) is kept now, so its money is not lost.
 */
const keptPayment = async (tx: Tx, orgId: string, invoice: Invoice, actorUserId: string | null) => {
  const [kept] = await tx
    .select({ folioId: folioPayments.folioId })
    .from(folioPayments)
    .where(eq(folioPayments.invoiceId, invoice.id));

  const [owner] =
    kept || invoice.referenceType !== INVOICE_REFERENCE || !invoice.referenceId
      ? []
      : await tx
          .select({ folioId: folios.id })
          .from(folios)
          .where(eq(folios.id, invoice.referenceId));

  const folioId = kept?.folioId ?? owner?.folioId;

  if (!folioId) {
    logger.warn({ orgId, invoiceId: invoice.id, status: invoice.status }, 'invoice of no folio');

    return null;
  }

  const folio = await lockFolio(tx, folioId);

  const payment = await saveInvoice(
    tx,
    { orgId, userId: actorUserId ?? CORE_ACTOR },
    folio.id,
    invoice,
  );

  return { folio, payment };
};

/** Core's answers can arrive out of order: one older than what is kept changes nothing. */
const stale = (payment: { status: Invoice['status']; refundedAmount: number }, invoice: Invoice) =>
  invoice.refundedAmount < payment.refundedAmount ||
  (SETTLED.includes(payment.status) && !SETTLED.includes(invoice.status));

export const syncInvoice = async (
  orgOf: string,
  invoice: Invoice,
  actorUserId: string | null = null,
) =>
  withOrg(orgOf, async (tx) => {
    const kept = await keptPayment(tx, orgOf, invoice, actorUserId);

    if (!kept) return undefined;

    const before = kept.payment;

    if (stale(before, invoice)) return before;

    const [saved] = await tx
      .update(folioPayments)
      .set({
        status: invoice.status,
        paidAmount: SETTLED.includes(invoice.status) ? (invoice.paidAmount ?? 0) : 0,
        refundedAmount: invoice.refundedAmount,
        refundedAt: invoice.refundedAmount > before.refundedAmount ? new Date() : undefined,
      })
      .where(eq(folioPayments.id, before.id))
      .returning(paymentColumns);

    const payment = found(saved, 'payment');

    await countGatewayChange(tx, orgOf, kept.folio.propertyId, {
      paymentId: payment.id,
      askedBy: before.createdBy,
      refundedBy: actorUserId,
      amount:
        payment.paidAmount - payment.refundedAmount - (before.paidAmount - before.refundedAmount),
    });

    // Money that leaves a closed folio unsettled reopens it, so what is owed is seen.
    const folio = (await totalOf(tx, kept.folio.id)).balance
      ? await reopened(tx, kept.folio)
      : kept.folio;

    const { balance } = await balanceChanged(tx, folio, {
      orgId: orgOf,
      reason: folioReason(`Payment ${payment.status}`, {}),
      actorUserId,
      dedupeKey: `payment:${payment.id}:${payment.status}:${payment.paidAmount}:${payment.refundedAmount}`,
    });

    // Paid in full: any other invoice asked for the same debt must stop taking money.
    if (payment.status === 'paid' && balance <= 0) await voidPendingInvoices(tx, orgOf, folio.id);

    // Paid or paid back to zero, a walk-in bill or an ended stay's folio closes.
    await closeIfFinished(tx, folio, actorUserId);

    await announcePayment(tx, folio, payment, {
      orgId: orgOf,
      receivedBy: null,
      refundedBy: actorUserId,
      refundedBefore: before.refundedAmount,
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
  /** Core's gateway; none: the organisation's default. */
  gatewayId?: string;
  /** Core's eBarimt config that issues the receipt; none: the organisation's default. */
  ebarimtId?: string;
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
    gatewayId: asked.gatewayId,
    ebarimtId: asked.ebarimtId,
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
  const id = randomUUID();

  await tx
    .insert(folioPayments)
    .values({
      id,
      receiptGroupId: id,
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
