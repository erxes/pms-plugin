import { randomUUID } from 'node:crypto';
import { enqueueJob } from '@erxes/plugin-sdk';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { core, PAYMENT_RECEIPT_JOB } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { folioPayments, folios } from '#/db/schema/folios.ts';
import { refusedByCore } from '#/lib/errors.ts';
import { IMPORTED_KEY } from '#/modules/reservations/services/imported.ts';
import { logger } from '#/runtime/logger.ts';
import type { FolioPaymentRow, FolioRow } from '../models/model.ts';
import { ebarimtConfigs, paymentChoiceOf } from './gateways.ts';

/** Core's recorded invoices for receipts; not `pms_folio`, so the invoice events pass them by. */
export const RECEIPT_REFERENCE = 'pms_folio_payment';

/** The desk's methods that get a receipt, by the method core records them under. */
const CORE_METHODS = { cash: 'cash', card: 'card', bank_transfer: 'transfer' } as const;

type CoreMethod = (typeof CORE_METHODS)[keyof typeof CORE_METHODS];

const coreMethodOf = (method: string): CoreMethod | null =>
  Object.entries(CORE_METHODS).find(([name]) => name === method)?.[1] ?? null;

const Payload = z.object({ receiptGroupId: z.string() });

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

/** The group's payments that get a receipt, oldest first. */
const receiptableOf = async (tx: Tx, receiptGroupId: string) => {
  const rows = await tx
    .select({
      id: folioPayments.id,
      folioId: folioPayments.folioId,
      method: folioPayments.method,
      status: folioPayments.status,
      paidAmount: folioPayments.paidAmount,
      refundedAmount: folioPayments.refundedAmount,
      idempotencyKey: folioPayments.idempotencyKey,
      receiptInvoiceId: folioPayments.receiptInvoiceId,
      currency: folios.currency,
    })
    .from(folioPayments)
    .innerJoin(folios, eq(folios.id, folioPayments.folioId))
    .where(eq(folioPayments.receiptGroupId, receiptGroupId))
    .orderBy(folioPayments.createdAt, folioPayments.id);

  return rows.filter((payment) => receiptable(payment, payment));
};

/**
 * Asks for the receipt of payments taken together, once the transaction that took them commits.
 * A group with nothing receiptable asks for nothing.
 */
export const queuePaymentReceipt = async (tx: Tx, orgId: string, receiptGroupId: string) => {
  const ids = (await receiptableOf(tx, receiptGroupId)).map(({ id }) => id);

  if (!ids.length) return;

  const group = inArray(folioPayments.id, ids);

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
  const payments = await receiptableOf(tx, receiptGroupId);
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
const sharesOf = ({ payments }: Group) => {
  const kept = new Map<CoreMethod, number>();

  for (const payment of payments) {
    const method = coreMethodOf(payment.method);

    if (method) {
      kept.set(method, (kept.get(method) ?? 0) + payment.paidAmount - payment.refundedAmount);
    }
  }

  return [...kept]
    .map(([method, amount]) => ({ method, amount }))
    .toSorted((a, b) => b.amount - a.amount);
};

/** What the desk is told when there is no eBarimt config to issue on. */
const NO_EBARIMT_CONFIG = 'Set up an eBarimt config for this property';

/**
 * The config core issues the group's receipt on: the property's, else the organisation's default.
 * None, or one that is off, and core would record the money with no receipt and no word of why.
 */
const configOf = async (orgId: string, group: Group) => {
  const configs = await ebarimtConfigs(orgId);

  const config =
    configs.find((each) => each.id === group.ebarimtId) ?? configs.find((each) => each.isDefault);

  return config?.status === 'active' ? config.id : null;
};

/** Keeps why the group got no receipt on its payments still without one, for the desk to see. */
const keepError = (orgId: string, group: Group, receiptError: string) =>
  withOrg(orgId, (tx) =>
    tx
      .update(folioPayments)
      .set({ receiptError })
      .where(
        and(
          inArray(
            folioPayments.id,
            group.payments.map(({ id }) => id),
          ),
          isNull(folioPayments.receiptInvoiceId),
        ),
      ),
  );

/** Records the group's money in core as one paid invoice, which core issues one receipt for. */
const issue = async (orgId: string, receiptGroupId: string, group: Group) => {
  const shares = sharesOf(group);
  const [largest] = shares;

  if (!largest) return 0;

  const ebarimtId = await configOf(orgId, group);

  if (!ebarimtId) {
    logger.warn({ orgId, receiptGroupId }, 'no eBarimt config to issue a payment receipt on');
    await keepError(orgId, group, NO_EBARIMT_CONFIG);

    return 0;
  }

  const amount = shares.reduce((sum, share) => sum + share.amount, 0);
  const ids = group.payments.map(({ id }) => id);

  const invoice = await core.forOrg(orgId).payments.recordPayment({
    amount,
    currency: group.folio.currency,
    method: largest.method,
    ...(shares.length > 1 ? { split: shares } : {}),
    description: `Folio ${group.folio.number}`,
    referenceType: RECEIPT_REFERENCE,
    referenceId: group.folio.id,
    dedupeKey: `${RECEIPT_REFERENCE}:${receiptGroupId}`,
    metadata: { folioId: group.folio.id, paymentIds: ids },
    ebarimtId,
  });

  await withOrg(orgId, (tx) =>
    tx
      .update(folioPayments)
      .set({ receiptInvoiceId: invoice.id, receiptError: null })
      .where(and(inArray(folioPayments.id, ids), isNull(folioPayments.receiptInvoiceId))),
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
    if (!refusedByCore(error)) throw error;

    logger.warn({ err: error, orgId, receiptGroupId }, 'core refused a payment receipt');
    await keepError(orgId, group, error.message);

    return 0;
  });
};
