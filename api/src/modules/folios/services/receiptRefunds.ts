import type { Invoice } from '@erxes/core-contract';
import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { core } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { folioPayments } from '#/db/schema/folios.ts';
import { refusedByCore } from '#/lib/errors.ts';
import { logger } from '#/runtime/logger.ts';
import { type GroupRow, RECEIPT_REFERENCE, receiptable, rowsOf } from './receiptGroups.ts';

// Keeps a receipt group's core invoice, and so its eBarimt receipt, at what its payments still hold.

type Held = Pick<Invoice, 'id' | 'status' | 'amount' | 'paidAmount' | 'refundedAmount'>;

/** What core's invoice still holds: paid less given back, nothing once it is refunded. */
const heldBy = (invoice: Held) =>
  invoice.status === 'paid' ? (invoice.paidAmount ?? invoice.amount) - invoice.refundedAmount : 0;

/** What the group's payments on the invoice still hold; one refunded or removed holds nothing. */
const keptOf = (rows: GroupRow[], invoiceId: string) =>
  rows
    .filter((row) => row.receiptInvoiceId === invoiceId && receiptable(row, row))
    .reduce((sum, row) => sum + row.paidAmount - row.refundedAmount, 0);

/**
 * Gives back in core what the group's invoice holds beyond what its payments still hold, as a
 * manual refund (the money went back at the desk); core then replaces the receipt with one for
 * the rest, or returns it. The dedupe key names how much core had given back before, so runs that
 * start from the same point, a repeated delivery or a retry after a lost answer, give back once;
 * a run that finds core moved on goes again from there. Returns how many refunds it made.
 */
const giveBack = async (orgId: string, receiptGroupId: string, invoice: Held): Promise<number> => {
  const rows = await withOrg(orgId, (tx) => rowsOf(tx, receiptGroupId));
  const kept = keptOf(rows, invoice.id);
  const due = heldBy(invoice) - kept;

  if (due < 0) {
    logger.warn(
      { orgId, receiptGroupId, invoiceId: invoice.id, kept, held: heldBy(invoice) },
      'core holds less for a payment receipt than its payments',
    );
  }

  if (due <= 0) return 0;

  const { invoice: after } = await core.forOrg(orgId).payments.refund({
    id: invoice.id,
    amount: due,
    reason: 'Refunded in PMS',
    manual: true,
    dedupeKey: `${RECEIPT_REFERENCE}:${receiptGroupId}:refunded:${invoice.refundedAmount}`,
  });

  // Core gave back nothing more: what it holds is what another run left, so stop.
  if (after.refundedAmount <= invoice.refundedAmount) return 0;

  return 1 + (await giveBack(orgId, receiptGroupId, after));
};

/** Shown on the payments whose receipt core did not replace or return, with how to fix it. */
export const NOT_GIVEN_BACK = 'eBarimt receipt not updated after refund: retry';

/** Keeps `receiptError` on the group's issued payments: what went wrong, or null once in step. */
const keepGiveBackError = (orgId: string, receiptGroupId: string, receiptError: string | null) =>
  withOrg(orgId, (tx) =>
    tx
      .update(folioPayments)
      .set({ receiptError })
      .where(
        and(
          eq(folioPayments.receiptGroupId, receiptGroupId),
          isNotNull(folioPayments.receiptInvoiceId),
          // Clearing touches only the payments that show an error.
          receiptError === null ? isNotNull(folioPayments.receiptError) : undefined,
        ),
      ),
  );

/**
 * Brings the group's issued receipt in step with its payments. A failure, core refusing or not
 * answering, is kept on the payments so the desk sees it and can retry with `receipt.issue` once
 * the job's own retries are spent; an error core did not refuse is rethrown, so the job retries.
 */
export const followRefunds = async (
  orgId: string,
  receiptGroupId: string,
  invoiceOf: () => Promise<Held>,
) => {
  try {
    const made = await giveBack(orgId, receiptGroupId, await invoiceOf());

    await keepGiveBackError(orgId, receiptGroupId, null);

    return made;
  } catch (error) {
    const refused = refusedByCore(error);

    logger.warn({ err: error, orgId, receiptGroupId }, 'a payment receipt was not given back');
    await keepGiveBackError(
      orgId,
      receiptGroupId,
      refused ? `${NOT_GIVEN_BACK} (${error.message})` : NOT_GIVEN_BACK,
    );

    if (refused) return 0;

    throw error;
  }
};

const Recorded = z.object({ paymentIds: z.array(z.string()) });

/** The folio's core invoice recorded for any of `ids`, through every page of its invoices. */
const recordedFor = async (
  orgId: string,
  folioId: string,
  ids: string[],
  cursor?: string,
): Promise<Invoice | null> => {
  const page = await core
    .forOrg(orgId)
    .payments.invoices({ referenceId: folioId, limit: 100, ...(cursor ? { cursor } : {}) });

  const invoice = page.data.find(
    (each) =>
      each.referenceType === RECEIPT_REFERENCE &&
      (Recorded.safeParse(each.metadata).data?.paymentIds ?? []).some((id) => ids.includes(id)),
  );

  if (invoice) return invoice;

  const next = page.pageInfo.endCursor;

  return page.pageInfo.hasNextPage && next ? recordedFor(orgId, folioId, ids, next) : null;
};

/**
 * The invoice core recorded for a group whose answer never came back, found after its payments
 * were refunded or removed, so there is nothing left to record it again with. It is kept on the
 * payments, to give back.
 */
export const lostRecord = async (orgId: string, rows: GroupRow[]) => {
  const asked = rows.filter(({ receiptRequestedAt }) => receiptRequestedAt);
  const [first] = asked;

  if (!first) return null;

  const ids = asked.map(({ id }) => id);
  const invoice = await recordedFor(orgId, first.folioId, ids);

  if (!invoice) return null;

  await withOrg(orgId, (tx) =>
    tx
      .update(folioPayments)
      .set({ receiptInvoiceId: invoice.id })
      .where(and(inArray(folioPayments.id, ids), isNull(folioPayments.receiptInvoiceId))),
  );

  return invoice;
};
