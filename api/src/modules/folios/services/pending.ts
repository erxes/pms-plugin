import { z } from 'zod';
import { core } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { refusedByCore } from '#/lib/coreErrors.ts';
import { inOrder } from '#/lib/sequence.ts';
import { pendingOf, syncInvoice } from './invoices.ts';

const Payload = z.object({ folioId: z.string() });

/**
 * Cancels an invoice in core and returns core's answer. One core will not cancel (paid a moment
 * ago, already expired) is read instead, so the folio shows what happened.
 */
export const cancelInCore = (orgId: string, invoiceId: string) => {
  const payments = core.forOrg(orgId).payments;

  return payments.cancelInvoice({ id: invoiceId }).catch((error: unknown) => {
    if (!refusedByCore(error)) throw error;

    return payments.getInvoice({ id: invoiceId });
  });
};

/** The job: cancels each pending invoice in core and keeps core's answer. */
export const cancelPendingInvoices = async (orgId: string, payload: Record<string, unknown>) => {
  const { folioId } = Payload.parse(payload);
  const pending = await withOrg(orgId, (tx) => pendingOf(tx, folioId));

  await inOrder(pending, async ({ invoiceId }) => {
    if (invoiceId) await syncInvoice(orgId, await cancelInCore(orgId, invoiceId));
  });

  return pending.length;
};
