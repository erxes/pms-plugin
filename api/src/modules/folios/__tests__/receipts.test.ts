import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { coreInvoice, emailedReceipts, issueReceipt } from '#/test/fake-payments.ts';
import {
  auditOf,
  type Client,
  clientAs,
  guest,
  hotel,
  newOrg,
  NIGHT,
  stayOf,
} from '#/test/helpers.ts';

/** A checked-in stay's folio with a paid payment request: its core invoice id. */
const paidFolio = async (client: Client) => {
  const place = await hotel(client);

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 1),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: reservation.id });
  const { folio } = await client.reservation.get({ id: reservation.id });
  const payment = await client.payment.request({ folioId: folio.id, amount: NIGHT });

  return { folioId: folio.id, invoiceId: payment.invoiceId ?? '' };
};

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
    await expect(client.receipt.resend({ paymentId: payment.id })).resolves.toMatchObject({
      ok: true,
    });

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

  it('prints and emails an issued receipt', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { folioId, invoiceId } = await paidFolio(client);
    const receipt = issueReceipt(org, invoiceId);

    const printed = await client.receipt.print({ folioId, id: receipt.id });

    expect(printed.paperSize).toBe('80mm');
    expect(printed.html).toContain(receipt.billId);
    await expect(
      client.receipt.email({ id: receipt.id, folioId, to: 'guest@example.com' }),
    ).resolves.toEqual({ ok: true });

    expect(emailedReceipts(org)).toEqual([{ id: receipt.id, to: 'guest@example.com' }]);
    expect(await auditOf(org)).toContainEqual({
      org_id: org,
      action: 'pms.folio.receipt_emailed',
      target_id: folioId,
    });
  });

  it('prints and emails a folio’s oldest receipt past its hundredth', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { folioId, invoiceId } = await paidFolio(client);
    const oldest = issueReceipt(org, invoiceId);

    for (let count = 0; count < 100; count += 1) issueReceipt(org, invoiceId);

    const printed = await client.receipt.print({ folioId, id: oldest.id });

    expect(printed.html).toContain(oldest.billId);
    await expect(
      client.receipt.email({ id: oldest.id, folioId, to: 'guest@example.com' }),
    ).resolves.toEqual({ ok: true });
  });

  it('refuses to print a replaced, failed or another organisation’s receipt', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { folioId, invoiceId } = await paidFolio(client);
    const replaced = issueReceipt(org, invoiceId, { inactiveAt: new Date().toISOString() });
    const failed = issueReceipt(org, invoiceId, { status: 'failed', billId: null });

    await expect(client.receipt.print({ folioId, id: replaced.id })).rejects.toMatchObject({
      code: 'RECEIPT_NOT_PRINTABLE',
      status: 409,
      message: 'Only an issued receipt that is still in force prints',
    });
    await expect(
      client.receipt.email({ id: failed.id, folioId, to: 'guest@example.com' }),
    ).rejects.toMatchObject({ code: 'RECEIPT_NOT_PRINTABLE' });

    const other = newOrg();
    const theirs = issueReceipt(other, (await paidFolio(clientAs(other))).invoiceId);

    await expect(client.receipt.print({ folioId, id: theirs.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      data: { record: 'receipt' },
    });
    await expect(
      client.receipt.email({ id: theirs.id, folioId, to: 'guest@example.com' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'receipt' } });
    expect(emailedReceipts(org)).toEqual([]);
  });

  it('prints for a member who sees folios, emails only for one who manages payments', async () => {
    const org = newOrg();
    const { folioId, invoiceId } = await paidFolio(clientAs(org));
    const receipt = issueReceipt(org, invoiceId);
    const viewer = clientAs(org, [PERMISSIONS.view, PERMISSIONS.folioView]);

    await expect(viewer.receipt.print({ folioId, id: receipt.id })).resolves.toMatchObject({
      paperSize: '80mm',
    });
    await expect(
      viewer.receipt.email({ id: receipt.id, folioId, to: 'guest@example.com' }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(
      clientAs(org).receipt.email({ id: receipt.id, folioId, to: 'not an email' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});
