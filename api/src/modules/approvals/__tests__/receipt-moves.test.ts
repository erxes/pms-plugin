import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { expect, it, vi } from 'vite-plus/test';
import { clientAs, newOrg } from '#/test/helpers.ts';
import { JOB_TOKEN, runQueuedJobs, serveApi } from '#/test/jobs.ts';
import { AMOUNT, stayingFolio } from '#/test/receipts.ts';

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

it('approves a refund whose payment got its receipt while the request waited', async () => {
  const org = newOrg();
  const client = clientAs(org);
  const folio = await stayingFolio(client);

  const payment = await client.payment.record({
    folioId: folio.id,
    method: 'cash',
    amount: AMOUNT,
  });

  await client.settings.update({ propertyId: folio.propertyId, approvalLimit: 1000 });

  const asked = await client.approval.request({
    requestId: crypto.randomUUID(),
    propertyId: folio.propertyId,
    reason: 'Paid twice',
    action: { type: 'payment.refund', paymentId: payment.id, amount: AMOUNT / 2 },
  });

  // The payment's eBarimt receipt is issued while the request waits.
  await runQueuedJobs(org);
  expect((await client.folio.get({ id: folio.id })).payments[0]?.receiptInvoiceId).not.toBeNull();

  await expect(client.approval.approve({ id: asked.id })).resolves.toMatchObject({
    status: 'approved',
  });
  await expect(client.folio.get({ id: folio.id })).resolves.toMatchObject({
    totals: { refunded: AMOUNT / 2 },
  });
});
