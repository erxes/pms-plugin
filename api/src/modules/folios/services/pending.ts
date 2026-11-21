import { ORPCError } from '@orpc/server';
import { z } from 'zod';
import { core } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { inOrder } from '#/lib/sequence.ts';
import { pendingOf, syncInvoice } from './invoices.ts';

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
