import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { addDays } from '#/lib/dates.ts';
import { setEbarimtConfigs } from '#/test/fake-ebarimt-configs.ts';
import { invoicesOf } from '#/test/fake-payments.ts';
import { loseAnswers } from '#/test/fake-recorded.ts';
import { clientAs, guest, hotel, newOrg } from '#/test/helpers.ts';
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

const NO_CONFIG = 'Set up an eBarimt config for this property';

describe('an eBarimt receipt for a recorded payment, held back', () => {
  it('waits for an eBarimt config, then the desk issues it', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folio = await stayingFolio(client);

    // The property's config is gone from core and the organisation has no default.
    setEbarimtConfigs(org, []);

    const payment = await client.payment.record({
      folioId: folio.id,
      method: 'cash',
      amount: AMOUNT,
    });

    await runQueuedJobs(org);

    expect(invoicesOf(org, RECEIPTS)).toEqual([]);
    await expect(paymentOf(client, folio.id, payment.id)).resolves.toMatchObject({
      status: 'paid',
      receiptInvoiceId: null,
      receiptError: NO_CONFIG,
    });

    setEbarimtConfigs(org);

    const issued = await client.receipt.issue({ paymentId: payment.id });

    expect(invoicesOf(org, RECEIPTS)).toHaveLength(1);
    expect(issued).toMatchObject({ receiptInvoiceId: invoicesOf(org, RECEIPTS)[0]?.id });
    expect(issued.receiptError).toBeNull();
    await expect(client.receipt.list({ folioId: folio.id })).resolves.toHaveLength(1);
  });

  it('waits while the only config there is is off', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const check = await walkInCheck(client, 'MNT', AMOUNT);

    setEbarimtConfigs(org, ['ebarimt-2']);
    await client.check.pay({
      id: check.id,
      payments: [{ method: 'card', amount: AMOUNT }],
      idempotencyKey: 'config-off',
    });
    await runQueuedJobs(org);

    const { folioId } = await client.check.get({ id: check.id });

    expect(invoicesOf(org, RECEIPTS)).toEqual([]);
    await expect(client.folio.get({ id: folioId ?? '' })).resolves.toMatchObject({
      payments: [{ receiptable: true, receiptError: NO_CONFIG }],
    });
  });

  it('is never issued for a payment brought from the old system', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const today = new Date().toISOString().slice(0, 10);
    const day = (offset: number) => addDays(today, offset);

    const imported = await client.reservation.import({
      externalReference: 'deal-1',
      propertyId: place.property.id,
      roomTypeId: place.roomType.id,
      ratePlanId: place.plan.id,
      roomId: place.rooms[0]?.id ?? null,
      checkIn: day(-30),
      checkOut: day(-29),
      adults: 1,
      status: 'checked_out',
      totalAmount: AMOUNT,
      createdAt: `${day(-40)}T09:00:00Z`,
      confirmedAt: `${day(-39)}T09:00:00Z`,
      checkedInAt: `${day(-30)}T14:00:00Z`,
      checkedOutAt: `${day(-29)}T11:00:00Z`,
      guests: [guest],
      charges: [
        { description: 'Room night', serviceDate: day(-30), unitPrice: AMOUNT, amount: AMOUNT },
      ],
      payments: [
        {
          method: 'cash',
          amount: AMOUNT,
          reference: 'till',
          paidAt: `${day(-30)}T10:00:00Z`,
          externalId: 'payment-1',
        },
      ],
    });

    const { folio } = await client.reservation.get({ id: imported.id });
    const { payments } = await client.folio.get({ id: folio?.id ?? '' });
    const [payment] = payments;

    expect(payments).toMatchObject([{ method: 'cash', receiptable: false }]);
    await expect(client.receipt.issue({ paymentId: payment?.id ?? '' })).rejects.toMatchObject({
      code: 'NOT_RECEIPTABLE',
    });
  });

  it('is being issued, not failed, when core does not answer the desk', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folio = await stayingFolio(client);

    const payment = await client.payment.record({
      folioId: folio.id,
      method: 'cash',
      amount: AMOUNT,
    });

    loseAnswers(org, 1);

    const pending = await client.receipt.issue({ paymentId: payment.id });

    expect(pending.receiptRequestedAt).not.toBeNull();
    expect(pending).toMatchObject({ receiptInvoiceId: null, receiptError: null });

    await runQueuedJobs(org, true);

    expect(invoicesOf(org, RECEIPTS)).toHaveLength(1);
    await expect(paymentOf(client, folio.id, payment.id)).resolves.toMatchObject({
      receiptInvoiceId: invoicesOf(org, RECEIPTS)[0]?.id,
    });
  });

  it('leaves the payment that gets none out of a check paid two ways', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const check = await walkInCheck(client, 'MNT', AMOUNT);

    await client.check.pay({
      id: check.id,
      payments: [
        { method: 'other', amount: 5_000_00 },
        { method: 'cash', amount: 15_000_00 },
      ],
      idempotencyKey: 'mixed-pay',
    });
    await runQueuedJobs(org);

    const { folioId } = await client.check.get({ id: check.id });
    const { payments } = await client.folio.get({ id: folioId ?? '' });
    const [invoice] = invoicesOf(org, RECEIPTS);

    expect(invoice).toMatchObject({ amount: 15_000_00, method: 'cash', methodSplit: null });
    expect(payments.find(({ method }) => method === 'other')).toMatchObject({
      receiptable: false,
      receiptRequestedAt: null,
      receiptInvoiceId: null,
    });
    expect(payments.find(({ method }) => method === 'cash')).toMatchObject({
      receiptable: true,
      receiptInvoiceId: invoice?.id,
    });
  });
});
