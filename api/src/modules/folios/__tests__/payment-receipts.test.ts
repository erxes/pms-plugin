import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { invoicesOf, payInvoice } from '#/test/fake-payments.ts';
import { clientAs, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';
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

describe('an eBarimt receipt for a recorded payment', () => {
  it('is issued once for cash, through core, without touching the payment or the folio', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folio = await stayingFolio(client);

    const payment = await client.payment.record({
      folioId: folio.id,
      method: 'cash',
      amount: AMOUNT,
    });

    const before = await client.folio.get({ id: folio.id });

    await expect(runQueuedJobs(org)).resolves.toContainEqual({
      name: 'payment_receipt',
      status: 204,
    });

    const [invoice] = invoicesOf(org, RECEIPTS);

    expect(invoicesOf(org, RECEIPTS)).toHaveLength(1);
    expect(invoice).toMatchObject({
      amount: AMOUNT,
      method: 'cash',
      methodSplit: null,
      referenceId: folio.id,
      ebarimtId: 'ebarimt-1',
      paid: true,
    });

    const after = await client.folio.get({ id: folio.id });

    expect(after.payments).toMatchObject([
      {
        id: payment.id,
        status: 'paid',
        amount: AMOUNT,
        paidAmount: AMOUNT,
        receiptGroupId: payment.id,
        receiptInvoiceId: invoice?.id,
        receiptError: null,
        receiptable: true,
      },
    ]);
    expect(after.payments[0]?.receiptRequestedAt).not.toBeNull();
    expect(after.totals).toEqual(before.totals);
    expect(after.status).toBe(before.status);
    await expect(client.receipt.list({ folioId: folio.id })).resolves.toMatchObject([
      { kind: 'put', status: 'success', totalAmount: AMOUNT },
    ]);
  });

  it('names a card a card and a bank transfer a transfer', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folio = await stayingFolio(client);

    await client.payment.record({ folioId: folio.id, method: 'card', amount: AMOUNT });
    await client.payment.record({ folioId: folio.id, method: 'bank_transfer', amount: AMOUNT });
    await runQueuedJobs(org);

    expect(
      invoicesOf(org, RECEIPTS)
        .map(({ method }) => method ?? '')
        .toSorted((a, b) => a.localeCompare(b)),
    ).toEqual(['card', 'transfer']);
  });

  it('is not for money taken another way, which the desk is told', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folio = await stayingFolio(client);

    const payment = await client.payment.record({
      folioId: folio.id,
      method: 'other',
      amount: AMOUNT,
    });

    await runQueuedJobs(org);

    expect(invoicesOf(org, RECEIPTS)).toEqual([]);
    await expect(paymentOf(client, folio.id, payment.id)).resolves.toMatchObject({
      receiptable: false,
      receiptRequestedAt: null,
    });
    await expect(client.receipt.issue({ paymentId: payment.id })).rejects.toMatchObject({
      code: 'NOT_RECEIPTABLE',
    });
  });

  it('is not recorded for a payment a gateway took, whose invoice core receipts itself', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folio = await stayingFolio(client);
    const asked = await client.payment.request({ folioId: folio.id });

    payInvoice(org, asked.invoiceId ?? '');
    await client.payment.refresh({ paymentId: asked.id });
    await runQueuedJobs(org);

    expect(invoicesOf(org, RECEIPTS)).toEqual([]);
    await expect(paymentOf(client, folio.id, asked.id)).resolves.toMatchObject({
      status: 'paid',
      receiptable: false,
    });
    await expect(client.receipt.issue({ paymentId: asked.id })).rejects.toMatchObject({
      code: 'NOT_RECEIPTABLE',
    });
  });

  it('is not for money taken in another currency', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const check = await walkInCheck(client, 'USD', 200_00);

    await client.check.pay({
      id: check.id,
      payments: [{ method: 'cash', amount: 200_00 }],
      idempotencyKey: 'usd-cash',
    });
    await runQueuedJobs(org);

    const { folioId } = await client.check.get({ id: check.id });

    expect(invoicesOf(org, RECEIPTS)).toEqual([]);
    await expect(client.folio.get({ id: folioId ?? '' })).resolves.toMatchObject({
      payments: [{ receiptable: false, receiptRequestedAt: null }],
    });
  });

  it('is one receipt for a check paid partly in cash and partly by card', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const check = await walkInCheck(client, 'MNT', AMOUNT);

    await client.check.pay({
      id: check.id,
      payments: [
        { method: 'card', amount: 8_000_00 },
        { method: 'cash', amount: 12_000_00 },
      ],
      idempotencyKey: 'split-pay-1',
    });
    await runQueuedJobs(org);

    const { folioId } = await client.check.get({ id: check.id });
    const { payments } = await client.folio.get({ id: folioId ?? '' });
    const [invoice] = invoicesOf(org, RECEIPTS);

    expect(invoicesOf(org, RECEIPTS)).toHaveLength(1);
    expect(invoice).toMatchObject({
      amount: AMOUNT,
      method: 'cash',
      methodSplit: [
        { method: 'cash', amount: 12_000_00 },
        { method: 'card', amount: 8_000_00 },
      ],
    });
    const card = payments.find(({ method }) => method === 'card');

    // The check's first payment names the group both share.
    expect(payments).toHaveLength(2);
    expect(
      payments.map(({ receiptGroupId, receiptInvoiceId }) => ({
        receiptGroupId,
        receiptInvoiceId,
      })),
    ).toEqual([
      { receiptGroupId: card?.id, receiptInvoiceId: invoice?.id },
      { receiptGroupId: card?.id, receiptInvoiceId: invoice?.id },
    ]);
    await expect(client.receipt.list({ folioId: folioId ?? '' })).resolves.toHaveLength(1);
  });

  it('is one receipt for each payment recorded on its own', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folio = await stayingFolio(client);

    await client.payment.record({ folioId: folio.id, method: 'cash', amount: 12_000_00 });
    await client.payment.record({ folioId: folio.id, method: 'card', amount: 8_000_00 });
    await runQueuedJobs(org);

    expect(invoicesOf(org, RECEIPTS).map(({ amount }) => amount)).toEqual([12_000_00, 8_000_00]);
    await expect(client.receipt.list({ folioId: folio.id })).resolves.toHaveLength(2);
  });

  it('is issued for a bank transfer matched from the statement', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const account = { bankCode: '050000', accountNumber: '5012345678' };

    await client.property.setBankTransfer({
      propertyId: place.property.id,
      on: true,
      recipient: 'Khan Hotel LLC',
      ...account,
    });

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: place.rooms[0]?.id,
      guests: [guest],
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: reservation.id });

    const { folio } = await client.reservation.get({ id: reservation.id });

    await expect(
      client.payment.reconcileBankTransfers({
        propertyId: place.property.id,
        currency: 'MNT',
        ...account,
        lines: [
          {
            id: 'bank-1',
            amount: folio.totals.balance,
            date: new Date().toISOString(),
            description: `Room ${reservation.number}`,
          },
        ],
      }),
    ).resolves.toMatchObject({ recorded: 1 });
    await runQueuedJobs(org);

    expect(invoicesOf(org, RECEIPTS)).toMatchObject([
      { method: 'transfer', amount: folio.totals.balance },
    ]);
  });
});
