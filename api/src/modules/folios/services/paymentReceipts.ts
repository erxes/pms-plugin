import { randomUUID } from 'node:crypto';
import { enqueueJob } from '@erxes/plugin-sdk';
import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { core, PAYMENT_RECEIPT_JOB } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { folioPayments, folios } from '#/db/schema/folios.ts';
import { refusedByCore } from '#/lib/errors.ts';
import { logger } from '#/runtime/logger.ts';
import { NO_EBARIMT_CONFIG } from '../rules/receiptErrors.ts';
import { ebarimtConfigs, paymentChoiceOf } from './gateways.ts';
import { followRefunds, lostRecord } from './receiptRefunds.ts';
import {
  type CoreMethod,
  coreMethodOf,
  type GroupRow,
  RECEIPT_REFERENCE,
  receiptable,
  rowsOf,
} from './receiptGroups.ts';

const Payload = z.object({ receiptGroupId: z.string() });

/**
 * Asks for the receipt of payments taken together, once the transaction that took them commits,
 * and again when one of them is refunded or removed, so core's receipt follows. A group with
 * nothing receiptable that was never asked for asks for nothing.
 */
export const queuePaymentReceipt = async (tx: Tx, orgId: string, receiptGroupId: string) => {
  const rows = await rowsOf(tx, receiptGroupId);
  const ids = rows.filter((row) => receiptable(row, row)).map(({ id }) => id);

  if (ids.length) {
    const group = inArray(folioPayments.id, ids);

    await tx
      .update(folioPayments)
      .set({ receiptRequestedAt: new Date() })
      .where(and(group, isNull(folioPayments.receiptRequestedAt)));
    await tx.update(folioPayments).set({ receiptError: null }).where(group);
  } else if (!rows.some(({ receiptRequestedAt }) => receiptRequestedAt)) {
    return;
  }

  await enqueueJob(tx, {
    orgId,
    name: PAYMENT_RECEIPT_JOB,
    payload: { receiptGroupId },
    dedupeKey: `${PAYMENT_RECEIPT_JOB}:${receiptGroupId}:${randomUUID()}`,
  });
};

/**
 * The desk asked for the group's receipt again: its payments asked before wait from now, and
 * the reason the last try left is cleared, so the row reads as on its way until core answers.
 */
export const askAgain = async (tx: Tx, receiptGroupId: string, at: Date) => {
  await tx
    .update(folioPayments)
    .set({ receiptRequestedAt: at, receiptError: null })
    .where(
      and(
        eq(folioPayments.receiptGroupId, receiptGroupId),
        isNotNull(folioPayments.receiptRequestedAt),
      ),
    );
};

const groupOf = async (tx: Tx, rows: GroupRow[]) => {
  const payments = rows.filter((row) => receiptable(row, row));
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

  if (!largest) return null;

  const ebarimtId = await configOf(orgId, group);

  if (!ebarimtId) {
    logger.warn({ orgId, receiptGroupId }, 'no eBarimt config to issue a payment receipt on');
    await keepError(orgId, group, NO_EBARIMT_CONFIG);

    return null;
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

  return invoice;
};

/** The group's core invoice, recorded now when it has none yet; a refusal is kept to show. */
const invoiceFor = async (orgId: string, receiptGroupId: string, rows: GroupRow[]) => {
  const group = await withOrg(orgId, (tx) => groupOf(tx, rows));

  if (!group) {
    // Nothing left to issue for: core may still hold one whose answer was lost before the refund.
    const lost = await lostRecord(orgId, rows);

    // Otherwise there is no receipt to fix, so an old refusal has nothing left to retry.
    if (!lost) {
      await withOrg(orgId, (tx) =>
        tx
          .update(folioPayments)
          .set({ receiptError: null })
          .where(
            and(
              inArray(
                folioPayments.id,
                rows.map(({ id }) => id),
              ),
              isNotNull(folioPayments.receiptError),
            ),
          ),
      );
    }

    return lost;
  }

  return issue(orgId, receiptGroupId, group).catch(async (error: unknown) => {
    if (!refusedByCore(error)) throw error;

    logger.warn({ err: error, orgId, receiptGroupId }, 'core refused a payment receipt');
    await keepError(orgId, group, error.message);

    return null;
  });
};

/**
 * The job: keeps a group's one receipt in step with what its payments hold. The first run records
 * the group in core as one paid invoice, under one dedupe key, so a repeated delivery, or an answer
 * lost on the way back, makes no second receipt; a refund or a removal then gives the difference
 * back in core, which replaces or returns the receipt. It never changes the payments' money.
 */
export const syncPaymentReceipt = async (orgId: string, payload: Record<string, unknown>) => {
  const { receiptGroupId } = Payload.parse(payload);
  const rows = await withOrg(orgId, (tx) => rowsOf(tx, receiptGroupId));
  const issued = rows.find(({ receiptInvoiceId }) => receiptInvoiceId)?.receiptInvoiceId;

  if (issued) {
    return followRefunds(orgId, receiptGroupId, () =>
      core.forOrg(orgId).payments.getInvoice({ id: issued }),
    );
  }

  const invoice = await invoiceFor(orgId, receiptGroupId, rows);

  return invoice ? 1 + (await followRefunds(orgId, receiptGroupId, async () => invoice)) : 0;
};
