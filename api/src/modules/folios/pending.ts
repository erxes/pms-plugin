import { randomUUID } from 'node:crypto';
import { enqueueJob } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { core, VOID_INVOICES_JOB } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { folioPayments } from '#/db/schema/folios.ts';
import { inOrder } from '#/lib/sequence.ts';
import { syncInvoice } from './invoices.ts';

const pendingOf = (tx: Tx, folioId: string) =>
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

const Payload = z.object({ folioId: z.string() });

const refused = (error: unknown) =>
  error instanceof ORPCError && error.status >= 400 && error.status < 500;

/**
 * The job: cancels each pending invoice in core and keeps core's answer. One core will not
 * cancel (paid a moment ago, already expired) is read instead, so the folio shows what happened.
 */
export const cancelPendingInvoices = async (orgId: string, payload: Record<string, unknown>) => {
  const { folioId } = Payload.parse(payload);
  const pending = await withOrg(orgId, (tx) => pendingOf(tx, folioId));
  const payments = core.forOrg(orgId).payments;

  await inOrder(pending, async ({ invoiceId }) => {
    if (!invoiceId) return;

    const invoice = await payments.cancelInvoice({ id: invoiceId }).catch((error: unknown) => {
      if (!refused(error)) throw error;

      return payments.getInvoice({ id: invoiceId });
    });

    await syncInvoice(orgId, invoice);
  });

  return pending.length;
};
