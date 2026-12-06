import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { invoicesOf, refuseInvoices, syncedInvoices } from '#/test/fake-payments.ts';
import { loseAnswers } from '#/test/fake-recorded.ts';
import { clientAs, newOrg } from '#/test/helpers.ts';
import { JOB_TOKEN, runQueuedJobs, serveApi } from '#/test/jobs.ts';
import { AMOUNT, paymentOf, RECEIPTS, stayingFolio, walkInCheck } from '#/test/receipts.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();

  return {
    ...sdk,
    verifyCoreJob: async (authorization: string | undefined, body: string) => {
      if (authorization !== `Bearer ${JOB_TOKEN}`) throw new Error('invalid signature');

      return PluginJobDelivery.parse(JSON.parse(body));
    },
  };
});

serveApi();

describe('an eBarimt receipt for a recorded payment, when things go wrong', () => {
  it('is issued once when the job comes again and the desk presses Issue at the same time', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folio = await stayingFolio(client);

    const payment = await client.payment.record({
      folioId: folio.id,
      method: 'cash',
      amount: AMOUNT,
    });

    await Promise.all([
      runQueuedJobs(org),
      runQueuedJobs(org, true),
      client.receipt.issue({ paymentId: payment.id }),
      client.receipt.issue({ paymentId: payment.id }),
    ]);
    await runQueuedJobs(org, true);

    expect(invoicesOf(org, RECEIPTS)).toHaveLength(1);
    await expect(client.receipt.list({ folioId: folio.id })).resolves.toHaveLength(1);
  });

  it('is issued once when core’s answer is lost and the job is retried', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folio = await stayingFolio(client);

    loseAnswers(org, 1);

    const payment = await client.payment.record({
      folioId: folio.id,
      method: 'cash',
      amount: AMOUNT,
    });

    await expect(runQueuedJobs(org)).resolves.toContainEqual({
      name: 'payment_receipt',
      status: 500,
    });
    await expect(paymentOf(client, folio.id, payment.id)).resolves.toMatchObject({
      receiptInvoiceId: null,
    });
    // Core retries the job it got no answer for.
    await expect(runQueuedJobs(org, true)).resolves.toContainEqual({
      name: 'payment_receipt',
      status: 204,
    });

    const [invoice] = invoicesOf(org, RECEIPTS);

    expect(invoicesOf(org, RECEIPTS)).toHaveLength(1);
    await expect(paymentOf(client, folio.id, payment.id)).resolves.toMatchObject({
      receiptInvoiceId: invoice?.id,
    });
    await expect(client.receipt.list({ folioId: folio.id })).resolves.toHaveLength(1);
  });

  it('keeps core’s refusal on the payment, and the desk issues it once eBarimt is back', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folio = await stayingFolio(client);

    refuseInvoices(org, 'eBarimt is off');

    const payment = await client.payment.record({
      folioId: folio.id,
      method: 'cash',
      amount: AMOUNT,
    });

    const taken = await client.folio.get({ id: folio.id });
    const money = (read: typeof taken) => ({ status: read.status, totals: read.totals });

    await expect(runQueuedJobs(org)).resolves.toContainEqual({
      name: 'payment_receipt',
      status: 204,
    });
    await expect(paymentOf(client, folio.id, payment.id)).resolves.toMatchObject({
      status: 'paid',
      amount: AMOUNT,
      paidAmount: AMOUNT,
      receiptInvoiceId: null,
      receiptError: 'eBarimt is off',
    });
    // The refusal is the receipt's alone: the payment, the balance and the folio stay as taken.
    expect(money(await client.folio.get({ id: folio.id }))).toEqual(money(taken));

    refuseInvoices(org, null);

    const [invoice] = invoicesOf(org, RECEIPTS);

    expect(invoice).toBeUndefined();
    const issued = await client.receipt.issue({ paymentId: payment.id });

    expect(invoicesOf(org, RECEIPTS)).toMatchObject([{ id: issued.receiptInvoiceId }]);
    expect(issued.receiptError).toBeNull();
    expect(money(await client.folio.get({ id: folio.id }))).toEqual(money(taken));
  });

  // FO-000072: a walk-in bill closed by cash after its QR invoice expired got no receipt.
  it('is issued for a closed walk-in bill paid in cash before receipts were automatic', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const check = await walkInCheck(client, 'MNT', AMOUNT);
    const { folioId } = await client.check.bill({ id: check.id });
    const id = folioId ?? '';
    const asked = await client.payment.request({ folioId: id, amount: 18_000_00 });
    const cash = await client.payment.record({ folioId: id, method: 'cash', amount: AMOUNT });

    await expect(client.folio.get({ id })).resolves.toMatchObject({
      status: 'closed',
      totals: { balance: 0 },
    });
    await withOrg(org, (tx) =>
      tx.execute(sql`update pms_folio_payments set receipt_requested_at = null`),
    );

    const issued = await client.receipt.issue({ paymentId: cash.id });

    expect(invoicesOf(org, RECEIPTS)).toMatchObject([{ amount: AMOUNT, method: 'cash' }]);
    await expect(paymentOf(client, id, asked.id)).resolves.toMatchObject({
      receiptable: false,
      receiptInvoiceId: null,
    });
    await expect(client.receipt.list({ folioId: id })).resolves.toMatchObject([
      { totalAmount: AMOUNT },
    ]);
    await expect(client.folio.get({ id })).resolves.toMatchObject({
      status: 'closed',
      totals: { balance: 0 },
    });
    await expect(client.receipt.issue({ paymentId: cash.id })).resolves.toMatchObject({
      receiptInvoiceId: issued.receiptInvoiceId,
    });
    expect(invoicesOf(org, RECEIPTS)).toHaveLength(1);
  });

  it('sends a receipt core failed to issue again, from its payment row', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folio = await stayingFolio(client);

    const payment = await client.payment.record({
      folioId: folio.id,
      method: 'cash',
      amount: AMOUNT,
    });

    // Not issued yet: there is nothing in core to send again.
    await expect(client.receipt.resend({ paymentId: payment.id })).rejects.toMatchObject({
      code: 'NOT_RECEIPTABLE',
    });

    await runQueuedJobs(org);
    const before = await client.folio.get({ id: folio.id });
    const issued = await paymentOf(client, folio.id, payment.id);

    await expect(client.receipt.resend({ paymentId: payment.id })).resolves.toMatchObject({
      ok: true,
    });
    expect(syncedInvoices(org)).toEqual([issued?.receiptInvoiceId]);
    expect(invoicesOf(org, RECEIPTS)).toHaveLength(1);
    await expect(client.folio.get({ id: folio.id })).resolves.toMatchObject({
      status: before.status,
      totals: before.totals,
    });
  });
});
