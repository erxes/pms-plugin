import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { setEbarimtConfigs, syncedInvoices } from '#/test/fake-payments.ts';
import { clientAs, newOrg } from '#/test/helpers.ts';
import { JOB_TOKEN, runQueuedJobs, serveApi } from '#/test/jobs.ts';
import { AMOUNT, paymentOf, stayingFolio } from '#/test/receipts.ts';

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

const NO_CONFIG = 'Set up an eBarimt config for this property';

describe('where the payments of a folio are with their eBarimt receipts', () => {
  it('says at once why a receipt was held back, with the server time', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folio = await stayingFolio(client);

    setEbarimtConfigs(org, []);

    const payment = await client.payment.record({
      folioId: folio.id,
      method: 'cash',
      amount: AMOUNT,
    });

    const asked = await client.receipt.states({ folioId: folio.id });

    expect(asked.payments).toMatchObject([
      {
        id: payment.id,
        receiptGroupId: payment.receiptGroupId,
        receiptInvoiceId: null,
        receiptError: null,
      },
    ]);
    expect(asked.payments[0]?.receiptRequestedAt).toBeInstanceOf(Date);
    expect(asked.now.getTime()).toBeGreaterThanOrEqual(
      asked.payments[0]?.receiptRequestedAt?.getTime() ?? Infinity,
    );

    await runQueuedJobs(org);

    await expect(client.receipt.states({ folioId: folio.id })).resolves.toMatchObject({
      payments: [{ id: payment.id, receiptInvoiceId: null, receiptError: NO_CONFIG }],
    });
  });

  it('is not read in another organisation or without the folio permission', async () => {
    const org = newOrg();
    const folio = await stayingFolio(clientAs(org));

    await expect(clientAs(newOrg()).receipt.states({ folioId: folio.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(clientAs(org, []).receipt.states({ folioId: folio.id })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: 'pms.folio.view' },
    });
  });
});

describe('asking for a payment receipt again', () => {
  it('waits from the new ask and clears the reason the last one left', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folio = await stayingFolio(client);

    setEbarimtConfigs(org, []);

    const payment = await client.payment.record({
      folioId: folio.id,
      method: 'cash',
      amount: AMOUNT,
    });

    await runQueuedJobs(org);

    const refused = await paymentOf(client, folio.id, payment.id);

    // Still no config: the new ask is stamped and comes back with the same reason.
    const again = await client.receipt.issue({ paymentId: payment.id });

    expect(again.receiptError).toBe(NO_CONFIG);
    expect(again.receiptRequestedAt?.getTime()).toBeGreaterThan(
      refused?.receiptRequestedAt?.getTime() ?? Infinity,
    );

    setEbarimtConfigs(org);

    const issued = await client.receipt.issue({ paymentId: payment.id });

    expect(issued.receiptError).toBeNull();
    expect(issued.receiptInvoiceId).not.toBeNull();
    expect(issued.receiptRequestedAt?.getTime()).toBeGreaterThan(
      again.receiptRequestedAt?.getTime() ?? Infinity,
    );
  });

  it('sends an issued receipt again from now, only in its own organisation', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folio = await stayingFolio(client);

    const payment = await client.payment.record({
      folioId: folio.id,
      method: 'cash',
      amount: AMOUNT,
    });

    await runQueuedJobs(org);

    const issued = await paymentOf(client, folio.id, payment.id);

    await expect(
      clientAs(newOrg()).receipt.resend({ paymentId: payment.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(syncedInvoices(org)).toEqual([]);

    const sent = await client.receipt.resend({ paymentId: payment.id });

    expect(sent.requestedAt.getTime()).toBeGreaterThan(
      issued?.receiptRequestedAt?.getTime() ?? Infinity,
    );
    await expect(paymentOf(client, folio.id, payment.id)).resolves.toMatchObject({
      receiptRequestedAt: sent.requestedAt,
      receiptError: null,
    });
  });
});
