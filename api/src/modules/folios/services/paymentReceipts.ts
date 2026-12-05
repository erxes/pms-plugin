import { randomUUID } from 'node:crypto';
import { enqueueJob } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { core, PAYMENT_RECEIPT_JOB } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { folioPayments, folios } from '#/db/schema/folios.ts';
import type { FolioPaymentRow, FolioRow } from '../models/model.ts';
import { paymentChoiceOf } from './gateways.ts';

/** Core's recorded invoices for receipts; not `pms_folio`, so the invoice events pass them by. */
export const RECEIPT_REFERENCE = 'pms_folio_payment';

/** The desk's methods that get a receipt, by the method core records them under. */
const CORE_METHODS = { cash: 'cash', card: 'card', bank_transfer: 'transfer' } as const;

type CoreMethod = (typeof CORE_METHODS)[keyof typeof CORE_METHODS];

const coreMethodOf = (method: string): CoreMethod | null =>
  Object.entries(CORE_METHODS).find(([name]) => name === method)?.[1] ?? null;

const Payload = z.object({ receiptGroupId: z.string() });

/** Money the hotel took itself, in tögrög, that it still holds, gets an eBarimt receipt. */
export const receiptable = (
  payment: Pick<FolioPaymentRow, 'method' | 'status' | 'paidAmount' | 'refundedAmount'>,
  folio: Pick<FolioRow, 'currency'>,
) =>
  coreMethodOf(payment.method) !== null &&
  payment.status === 'paid' &&
  payment.paidAmount - payment.refundedAmount > 0 &&
  folio.currency === 'MNT';

/** Asks for the receipt of payments taken together, once the transaction that took them commits. */
export const queuePaymentReceipt = async (tx: Tx, orgId: string, receiptGroupId: string) => {
  const group = eq(folioPayments.receiptGroupId, receiptGroupId);

  await tx
    .update(folioPayments)
    .set({ receiptRequestedAt: new Date() })
    .where(and(group, isNull(folioPayments.receiptRequestedAt)));
  await tx.update(folioPayments).set({ receiptError: null }).where(group);
  await enqueueJob(tx, {
    orgId,
    name: PAYMENT_RECEIPT_JOB,
    payload: { receiptGroupId },
    dedupeKey: `${PAYMENT_RECEIPT_JOB}:${receiptGroupId}:${randomUUID()}`,
  });
};

const groupOf = async (tx: Tx, receiptGroupId: string) => {
  const payments = await tx
    .select({
      id: folioPayments.id,
      folioId: folioPayments.folioId,
      method: folioPayments.method,
      status: folioPayments.status,
      paidAmount: folioPayments.paidAmount,
      refundedAmount: folioPayments.refundedAmount,
      receiptInvoiceId: folioPayments.receiptInvoiceId,
    })
    .from(folioPayments)
    .where(eq(folioPayments.receiptGroupId, receiptGroupId))
    .orderBy(folioPayments.createdAt, folioPayments.id);

  const [first] = payments;

  if (!first) return null;

  const [folio] = await tx
    .select({
      id: folios.id,
      number: folios.number,
      currency: folios.currency,
      propertyId: folios.propertyId,
    })
    .from(folios)
    .where(eq(folios.id, first.folioId));

  if (!folio) return null;

  const { ebarimtId } = await paymentChoiceOf(tx, folio.propertyId);

  return { payments, folio, ebarimtId };
};

type Group = NonNullable<Awaited<ReturnType<typeof groupOf>>>;

/** What each method still holds, the largest share first. */
const sharesOf = ({ payments, folio }: Group) => {
  const kept = new Map<CoreMethod, number>();

  for (const payment of payments) {
    const method = coreMethodOf(payment.method);

    if (method && receiptable(payment, folio)) {
      kept.set(method, (kept.get(method) ?? 0) + payment.paidAmount - payment.refundedAmount);
    }
  }

  return [...kept]
    .map(([method, amount]) => ({ method, amount }))
    .toSorted((a, b) => b.amount - a.amount);
};

const refused = (error: unknown): error is ORPCError<string, unknown> =>
  error instanceof ORPCError && error.status >= 400 && error.status < 500;

/** Records the group's money in core as one paid invoice, which core issues one receipt for. */
const issue = async (orgId: string, receiptGroupId: string, group: Group) => {
  const shares = sharesOf(group);
  const [largest] = shares;

  if (!largest) return 0;

  const amount = shares.reduce((sum, share) => sum + share.amount, 0);

  const invoice = await core.forOrg(orgId).payments.recordPayment({
    amount,
    currency: group.folio.currency,
    method: largest.method,
    ...(shares.length > 1 ? { split: shares } : {}),
    description: `Folio ${group.folio.number}`,
    referenceType: RECEIPT_REFERENCE,
    referenceId: group.folio.id,
    dedupeKey: `${RECEIPT_REFERENCE}:${receiptGroupId}`,
    metadata: { folioId: group.folio.id, paymentIds: group.payments.map(({ id }) => id) },
    ebarimtId: group.ebarimtId ?? undefined,
  });

  await withOrg(orgId, (tx) =>
    tx
      .update(folioPayments)
      .set({ receiptInvoiceId: invoice.id, receiptError: null })
      .where(
        and(
          eq(folioPayments.receiptGroupId, receiptGroupId),
          isNull(folioPayments.receiptInvoiceId),
        ),
      ),
  );

  return 1;
};

/**
 * The job: issues the receipt of a group of payments once. Core records each group under one
 * dedupe key, so a repeated delivery, or an answer lost on the way back, makes no second receipt.
 * A refusal (eBarimt off, a bad config) is kept on the payments to show; anything else retries.
 */
export const syncPaymentReceipt = async (orgId: string, payload: Record<string, unknown>) => {
  const { receiptGroupId } = Payload.parse(payload);
  const group = await withOrg(orgId, (tx) => groupOf(tx, receiptGroupId));

  if (!group || group.payments.some((payment) => payment.receiptInvoiceId)) return 0;

  return issue(orgId, receiptGroupId, group).catch(async (error: unknown) => {
    if (!refused(error)) throw error;

    await withOrg(orgId, (tx) =>
      tx
        .update(folioPayments)
        .set({ receiptError: error.message })
        .where(eq(folioPayments.receiptGroupId, receiptGroupId)),
    );

    return 0;
  });
};
