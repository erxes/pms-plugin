import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { NOT_GIVEN_BACK } from '../services/receiptRefunds.ts';
import { setCoreDown } from '#/test/fake-core.ts';
import { invoicesOf } from '#/test/fake-payments.ts';
import { loseAnswers } from '#/test/fake-recorded.ts';
import { heldRefunds, holdRefunds, refundsOf } from '#/test/fake-refunds.ts';
import { type Client, clientAs, newOrg } from '#/test/helpers.ts';
import { JOB_TOKEN, runQueuedJobs, serveApi } from '#/test/jobs.ts';
import { activeReceipts, AMOUNT, paymentOf, RECEIPTS, stayingFolio } from '#/test/receipts.ts';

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

/** A cash payment on a staying folio, its receipt issued. */
const issuedCash = async (org: string, client: Client) => {
  const folio = await stayingFolio(client);

  const payment = await client.payment.record({
    folioId: folio.id,
    method: 'cash',
    amount: AMOUNT,
  });

  await runQueuedJobs(org);

  return { folio, payment };
};

describe('the eBarimt receipt of a refunded payment, when things go wrong', () => {
  it('gives the money back in core once when its answer is lost and the job is retried', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { folio, payment } = await issuedCash(org, client);

    await client.payment.refundRecorded({
      paymentId: payment.id,
      amount: 5_000_00,
      reason: 'Overpaid',
    });
    loseAnswers(org, 1);

    await expect(runQueuedJobs(org)).resolves.toContainEqual({
      name: 'payment_receipt',
      status: 500,
    });
    await expect(runQueuedJobs(org, true)).resolves.not.toContainEqual({
      name: 'payment_receipt',
      status: 500,
    });

    expect(refundsOf(org)).toMatchObject([{ amount: 5_000_00 }]);
    await expect(activeReceipts(client, folio.id)).resolves.toMatchObject([
      { totalAmount: 15_000_00 },
    ]);
  });

  it('gives the money back in core once when the job comes twice at once', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { folio, payment } = await issuedCash(org, client);

    await client.payment.refundRecorded({
      paymentId: payment.id,
      amount: 5_000_00,
      reason: 'Overpaid',
    });
    // Both runs read core before either gives back.
    holdRefunds(org, 2);
    await Promise.all([runQueuedJobs(org), runQueuedJobs(org, true)]);

    expect(refundsOf(org)).toMatchObject([{ amount: 5_000_00 }]);
    await expect(activeReceipts(client, folio.id)).resolves.toMatchObject([
      { totalAmount: 15_000_00 },
    ]);
  });

  it('gives back only what was refunded when the jobs of two refunds race', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { folio, payment } = await issuedCash(org, client);

    await client.payment.refundRecorded({ paymentId: payment.id, amount: 5_000_00, reason: 'A' });
    holdRefunds(org, 2);

    // The first refund's job read what the payment keeps and waits on core...
    const first = runQueuedJobs(org);

    await vi.waitFor(() => expect(heldRefunds(org)).toBe(1));
    // ...while the desk refunds again and that job reads the new amount.
    await client.payment.refundRecorded({ paymentId: payment.id, amount: 5_000_00, reason: 'B' });
    await runQueuedJobs(org);
    await first;

    expect(invoicesOf(org, RECEIPTS)).toMatchObject([{ amount: AMOUNT, refunded: 10_000_00 }]);
    await expect(activeReceipts(client, folio.id)).resolves.toMatchObject([
      { totalAmount: 10_000_00 },
    ]);
  });

  it('returns the receipt of a payment removed after core recorded it but its answer was lost', async () => {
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
    await client.payment.cancelRecorded({ paymentId: payment.id, reason: 'Wrong folio' });
    await runQueuedJobs(org, true);

    expect(invoicesOf(org, RECEIPTS)).toMatchObject([{ amount: AMOUNT, refunded: AMOUNT }]);
    expect(refundsOf(org)).toHaveLength(1);
    await expect(activeReceipts(client, folio.id)).resolves.toEqual([]);
  });

  it('keeps a return core missed on the payment until the desk retries it', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { folio, payment } = await issuedCash(org, client);

    setCoreDown(org, true);
    await client.payment.cancelRecorded({ paymentId: payment.id, reason: 'Wrong folio' });

    await expect(runQueuedJobs(org)).resolves.toContainEqual({
      name: 'payment_receipt',
      status: 500,
    });
    await expect(paymentOf(client, folio.id, payment.id)).resolves.toMatchObject({
      status: 'cancelled',
      receiptable: false,
      receiptInvoiceId: invoicesOf(org, RECEIPTS)[0]?.id,
      receiptError: NOT_GIVEN_BACK,
    });
    await expect(activeReceipts(client, folio.id)).resolves.toHaveLength(1);

    const before = await client.folio.get({ id: folio.id });

    setCoreDown(org, false);
    await expect(client.receipt.issue({ paymentId: payment.id })).resolves.toMatchObject({
      status: 'cancelled',
      receiptError: null,
    });

    expect(refundsOf(org)).toMatchObject([{ amount: AMOUNT, method: 'manual' }]);
    await expect(activeReceipts(client, folio.id)).resolves.toEqual([]);
    await expect(client.receipt.list({ folioId: folio.id })).resolves.toMatchObject([
      { kind: 'return' },
      { kind: 'put' },
    ]);

    const after = await client.folio.get({ id: folio.id });

    expect(after.payments).toMatchObject(
      before.payments.map(({ id, status, paidAmount, refundedAmount }) => ({
        id,
        status,
        paidAmount,
        refundedAmount,
      })),
    );
    expect(after.totals).toEqual(before.totals);
    expect(after.status).toBe(before.status);

    // Asked again, the receipt is already in step.
    await client.receipt.issue({ paymentId: payment.id });

    expect(refundsOf(org)).toHaveLength(1);
    await expect(client.receipt.list({ folioId: folio.id })).resolves.toHaveLength(2);
  });
});
