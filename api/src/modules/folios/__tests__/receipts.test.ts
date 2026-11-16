import { describe, expect, it } from 'vite-plus/test';
import { coreInvoice, issueReceipt } from '#/test/fake-payments.ts';
import { clientAs, guest, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';

describe('folio eBarimt receipts', () => {
  it('asks core for a company receipt, lists it and changes who it is for', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: place.rooms[0]?.id,
      guests: [guest],
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: reservation.id });
    const { folio } = await client.reservation.get({ id: reservation.id });

    const payment = await client.payment.request({
      folioId: folio.id,
      amount: NIGHT,
      taxBuyer: { companyNo: '5317878' },
    });

    expect(payment.invoiceId).toBeTruthy();
    const invoiceId = payment.invoiceId ?? '';

    expect(coreInvoice(org, invoiceId)?.taxBuyer).toEqual({ companyNo: '5317878' });
    await expect(client.receipt.list({ folioId: folio.id })).resolves.toEqual([]);

    const first = issueReceipt(org, invoiceId);

    await client.receipt.setBuyer({ paymentId: payment.id, taxBuyer: { consumerNo: '12345678' } });
    expect(coreInvoice(org, invoiceId)?.taxBuyer).toEqual({ consumerNo: '12345678' });

    const second = issueReceipt(org, invoiceId, { consumerNo: '12345678' });

    await expect(client.receipt.list({ folioId: folio.id })).resolves.toMatchObject([
      { id: second.id, consumerNo: '12345678', status: 'success' },
      { id: first.id, buyerType: 'B2B_RECEIPT', totalAmount: NIGHT },
    ]);
    await expect(client.receipt.resend({ paymentId: payment.id })).resolves.toEqual({ ok: true });

    // Turned off: core returns the issued receipt.
    await client.receipt.setBuyer({ paymentId: payment.id, taxReceipt: false });
    expect(coreInvoice(org, invoiceId)).toMatchObject({
      taxReceipt: false,
      taxBuyer: { consumerNo: '12345678' },
    });
  });

  it('asks core for no receipt for a payment that needs none', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: place.rooms[0]?.id,
      guests: [guest],
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: reservation.id });
    const { folio } = await client.reservation.get({ id: reservation.id });

    const payment = await client.payment.request({ folioId: folio.id, taxReceipt: false });

    expect(coreInvoice(org, payment.invoiceId ?? '')).toMatchObject({
      taxReceipt: false,
      taxBuyer: null,
    });
  });

  it('refuses a receipt buyer for a payment recorded by hand', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: place.rooms[0]?.id,
      guests: [guest],
      confirm: true,
    });

    const { folio } = await client.reservation.get({ id: reservation.id });
    const cash = await client.payment.record({ folioId: folio.id, method: 'cash', amount: 1000 });

    await expect(
      client.receipt.setBuyer({ paymentId: cash.id, taxBuyer: { consumerNo: '12345678' } }),
    ).rejects.toThrow('recorded by hand');
  });
});
