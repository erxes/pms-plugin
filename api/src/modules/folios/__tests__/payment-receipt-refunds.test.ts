import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { setEbarimtConfigs } from '#/test/fake-ebarimt-configs.ts';
import { invoicesOf } from '#/test/fake-payments.ts';
import { refundsOf } from '#/test/fake-refunds.ts';
import { clientAs, newOrg } from '#/test/helpers.ts';
import { JOB_TOKEN, runQueuedJobs, serveApi } from '#/test/jobs.ts';
import {
  activeReceipts,
  AMOUNT,
  paymentOf,
  RECEIPTS,
  stayingFolio,
  walkInCheck,
} from '#/test/receipts.ts';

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

describe('the eBarimt receipt of a refunded payment', () => {
  it('refunding the card leg of a split shrinks the one receipt to 12000', async () => {
    const org = newOrg();
    const client = clientAs(org);
    // More than is handed over, so the walk-in bill stays open for the refund.
    const check = await walkInCheck(client, 'MNT', 25_000_00);

    await client.check.pay({
      id: check.id,
      payments: [
        { method: 'cash', amount: 12_000_00 },
        { method: 'card', amount: 8_000_00 },
      ],
      idempotencyKey: 'split-refund-1',
    });
    await runQueuedJobs(org);

    const folioId = (await client.check.get({ id: check.id })).folioId ?? '';
    const { payments } = await client.folio.get({ id: folioId });
    const card = payments.find(({ method }) => method === 'card');

    await client.payment.refundRecorded({
      paymentId: card?.id ?? '',
      amount: 8_000_00,
      reason: 'Card reversed',
    });

    const before = await client.folio.get({ id: folioId });

    await runQueuedJobs(org);

    expect(invoicesOf(org, RECEIPTS)).toMatchObject([{ amount: AMOUNT, refunded: 8_000_00 }]);
    expect(refundsOf(org)).toMatchObject([{ amount: 8_000_00, method: 'manual' }]);
    await expect(activeReceipts(client, folioId)).resolves.toMatchObject([
      { totalAmount: 12_000_00 },
    ]);

    const after = await client.folio.get({ id: folioId });

    expect(after.payments).toEqual(before.payments);
    expect(after.totals).toEqual(before.totals);
    expect(after.status).toBe(before.status);
  });

  it('partial refund replaces the receipt', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folio = await stayingFolio(client);

    const payment = await client.payment.record({
      folioId: folio.id,
      method: 'cash',
      amount: AMOUNT,
    });

    await runQueuedJobs(org);
    await client.payment.refundRecorded({
      paymentId: payment.id,
      amount: 5_000_00,
      reason: 'Overpaid',
    });

    const before = await client.folio.get({ id: folio.id });

    await runQueuedJobs(org);

    expect(invoicesOf(org, RECEIPTS)).toMatchObject([{ amount: AMOUNT, refunded: 5_000_00 }]);
    await expect(activeReceipts(client, folio.id)).resolves.toMatchObject([
      { totalAmount: 15_000_00 },
    ]);
    await expect(client.receipt.list({ folioId: folio.id })).resolves.toHaveLength(2);

    const after = await client.folio.get({ id: folio.id });

    expect(after.payments).toEqual(before.payments);
    expect(after.totals).toEqual(before.totals);
  });

  it('removing a payment returns its receipt', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folio = await stayingFolio(client);

    const payment = await client.payment.record({
      folioId: folio.id,
      method: 'cash',
      amount: AMOUNT,
    });

    await runQueuedJobs(org);
    await client.payment.cancelRecorded({ paymentId: payment.id, reason: 'Wrong folio' });
    await runQueuedJobs(org);

    expect(invoicesOf(org, RECEIPTS)).toMatchObject([{ amount: AMOUNT, refunded: AMOUNT }]);
    await expect(activeReceipts(client, folio.id)).resolves.toEqual([]);
    await expect(client.receipt.list({ folioId: folio.id })).resolves.toMatchObject([
      { kind: 'return' },
      { kind: 'put' },
    ]);
    await expect(paymentOf(client, folio.id, payment.id)).resolves.toMatchObject({
      status: 'cancelled',
      paidAmount: 0,
    });
  });

  it('refund before issuance issues for the kept amount only', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folio = await stayingFolio(client);

    const payment = await client.payment.record({
      folioId: folio.id,
      method: 'cash',
      amount: AMOUNT,
    });

    await client.payment.refundRecorded({
      paymentId: payment.id,
      amount: 5_000_00,
      reason: 'Overpaid',
    });
    await runQueuedJobs(org);

    expect(invoicesOf(org, RECEIPTS)).toMatchObject([{ amount: 15_000_00 }]);
    expect(refundsOf(org)).toEqual([]);
    await expect(activeReceipts(client, folio.id)).resolves.toMatchObject([
      { totalAmount: 15_000_00 },
    ]);

    // A later refund gives back only itself: the first was never in core's invoice.
    await client.payment.refundRecorded({
      paymentId: payment.id,
      amount: 5_000_00,
      reason: 'Overpaid again',
    });
    await runQueuedJobs(org);

    expect(refundsOf(org)).toMatchObject([{ amount: 5_000_00, method: 'manual' }]);
    await expect(activeReceipts(client, folio.id)).resolves.toMatchObject([
      { totalAmount: 10_000_00 },
    ]);
  });

  it('removing a payment before its receipt is issued issues nothing', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folio = await stayingFolio(client);

    const payment = await client.payment.record({
      folioId: folio.id,
      method: 'cash',
      amount: AMOUNT,
    });

    await client.payment.cancelRecorded({ paymentId: payment.id, reason: 'Typo' });
    await runQueuedJobs(org);

    expect(invoicesOf(org, RECEIPTS)).toEqual([]);
    await expect(client.receipt.list({ folioId: folio.id })).resolves.toEqual([]);
    await expect(paymentOf(client, folio.id, payment.id)).resolves.toMatchObject({
      receiptInvoiceId: null,
      receiptError: null,
    });
    // With no receipt to fix, the desk cannot ask for one either.
    await expect(client.receipt.issue({ paymentId: payment.id })).rejects.toMatchObject({
      code: 'NOT_RECEIPTABLE',
    });
  });

  it('a payment from before receipts were automatic, refunded in part, asks for none', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folio = await stayingFolio(client);

    // No config, so the job queued with it issues nothing...
    setEbarimtConfigs(org, []);

    const payment = await client.payment.record({
      folioId: folio.id,
      method: 'cash',
      amount: AMOUNT,
    });

    await runQueuedJobs(org);
    setEbarimtConfigs(org);
    // ...and it reads as recorded before this release: never asked for.
    await withOrg(org, (tx) =>
      tx.execute(
        sql`update pms_folio_payments set receipt_requested_at = null, receipt_error = null`,
      ),
    );
    await client.payment.refundRecorded({
      paymentId: payment.id,
      amount: 5_000_00,
      reason: 'Overpaid',
    });
    await runQueuedJobs(org);

    expect(invoicesOf(org, RECEIPTS)).toEqual([]);
    await expect(paymentOf(client, folio.id, payment.id)).resolves.toMatchObject({
      receiptable: true,
      receiptRequestedAt: null,
    });
  });
});
