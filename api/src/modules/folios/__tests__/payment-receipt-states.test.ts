import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { setEbarimtConfigs } from '#/test/fake-ebarimt-configs.ts';
import { syncedInvoices } from '#/test/fake-payments.ts';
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
  it('says when a receipt was asked for, with the server time', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folio = await stayingFolio(client);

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
  });

  it('says at once that no eBarimt config is on, and asks core for no receipt', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folio = await stayingFolio(client);

    setEbarimtConfigs(org, []);

    const payment = await client.payment.record({
      folioId: folio.id,
      method: 'cash',
      amount: AMOUNT,
    });

    const held = {
      payments: [
        {
          id: payment.id,
          receiptRequestedAt: null,
          receiptInvoiceId: null,
          receiptError: NO_CONFIG,
        },
      ],
    };

    await expect(client.receipt.states({ folioId: folio.id })).resolves.toMatchObject(held);

    await runQueuedJobs(org);

    await expect(client.receipt.states({ folioId: folio.id })).resolves.toMatchObject(held);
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

    expect(await paymentOf(client, folio.id, payment.id)).toMatchObject({
      receiptRequestedAt: null,
      receiptError: NO_CONFIG,
    });

    // Still no config: the new ask is stamped and comes back with the same reason.
    const again = await client.receipt.issue({ paymentId: payment.id });

    expect(again.receiptError).toBe(NO_CONFIG);
    expect(again.receiptRequestedAt).toBeInstanceOf(Date);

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

describe('whether core issues the receipts of a folio’s gateway payments', () => {
  it('says so while the property’s config, else the default, is on, and not once none is', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folio = await stayingFolio(client);

    await expect(client.receipt.issuer({ folioId: folio.id })).resolves.toEqual({ issues: true });

    // The property's config turned off: core takes the money with no receipt.
    const { propertyId: property } = await client.folio.get({ id: folio.id });

    await client.property.setPayments({
      propertyId: property,
      gatewayIds: [],
      ebarimtId: 'ebarimt-2',
    });
    await expect(client.receipt.issuer({ folioId: folio.id })).resolves.toEqual({ issues: false });

    // No config of its own: the organisation's default issues, until there is none.
    await client.property.setPayments({ propertyId: property, gatewayIds: [], ebarimtId: null });
    await expect(client.receipt.issuer({ folioId: folio.id })).resolves.toEqual({ issues: true });

    setEbarimtConfigs(org, []);
    await expect(client.receipt.issuer({ folioId: folio.id })).resolves.toEqual({ issues: false });
  });

  it('is not read in another organisation or without the folio permission', async () => {
    const org = newOrg();
    const folio = await stayingFolio(clientAs(org));

    await expect(clientAs(newOrg()).receipt.issuer({ folioId: folio.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(clientAs(org, []).receipt.issuer({ folioId: folio.id })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: 'pms.folio.view' },
    });
  });
});
