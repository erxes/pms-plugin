import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { eventsTo } from '#/test/core-events.ts';
import { fakeCore } from '#/test/fake-core.ts';
import { payableInvoices, payInvoice } from '#/test/fake-payments.ts';
import { type Client, clientAs, guest, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';
import { servedApp } from '#/test/website.ts';

// What core says of a gateway invoice, in the orders and at the moments a real core says it.

vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();

  return {
    ...sdk,
    verifyCoreEvent: (authorization: string | undefined, body: string) =>
      authorization === 'Bearer event'
        ? Promise.resolve(sdk.DeliveredEvent.parse(JSON.parse(body)))
        : Promise.reject(new Error('invalid signature')),
  };
});

const deliver = eventsTo(servedApp());

type Call = 'createInvoice' | 'getInvoice';

const held = new Map<string, { call: Call; asked: () => void; answer: Promise<void> }>();
const coreOf = fakeCore.forOrg;

/**
 * Core's next answer to `call` for the organisation waits for `release()`. `asked` resolves once
 * core has done the work, so a test acts between core's work and its answer arriving.
 */
const holdAnswer = (org: string, call: Call) => {
  const asked = Promise.withResolvers<void>();
  const answer = Promise.withResolvers<void>();

  held.set(org, { call, asked: asked.resolve, answer: answer.promise });

  return { asked: asked.promise, release: answer.resolve };
};

vi.spyOn(fakeCore, 'forOrg').mockImplementation((org) => {
  const core = coreOf(org);

  const late = async <Answer>(call: Call, answer: Answer) => {
    const waiting = held.get(org);

    if (waiting?.call !== call) return answer;

    held.delete(org);
    waiting.asked();
    await waiting.answer;

    return answer;
  };

  return {
    ...core,
    payments: {
      ...core.payments,
      createInvoice: async (input: Parameters<typeof core.payments.createInvoice>[0]) =>
        late('createInvoice', await core.payments.createInvoice(input)),
      getInvoice: async (input: { id: string }) =>
        late('getInvoice', await core.payments.getInvoice(input)),
    },
  };
});

const about = (invoiceId: string) => ({ payload: { invoiceId, referenceType: 'pms_folio' } });

const stayingFolio = async (client: Client) => {
  const place = await hotel(client);

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 1),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: reservation.id });

  return (await client.reservation.get({ id: reservation.id })).folio.id;
};

/** A folio whose one night was paid through the gateway. */
const paidFolio = async (org: string, client: Client) => {
  const folioId = await stayingFolio(client);
  const payment = await client.payment.request({ folioId });
  const invoiceId = payment.invoiceId ?? '';

  payInvoice(org, invoiceId);
  await expect(deliver(org, 'core.payment.paid', about(invoiceId))).resolves.toBe(204);

  return { folioId, paymentId: payment.id, invoiceId };
};

describe('gateway invoices', () => {
  it('keeps and applies a paid invoice of the folio that was never saved here', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folioId = await stayingFolio(client);

    // Core made the invoice; the plugin stopped before it saved its payment row.
    const invoice = await fakeCore.forOrg(org).payments.createInvoice({
      amount: NIGHT,
      referenceType: 'pms_folio',
      referenceId: folioId,
    });

    payInvoice(org, invoice.id);

    await expect(deliver(org, 'core.payment.paid', about(invoice.id))).resolves.toBe(204);

    const folio = await client.folio.get({ id: folioId });

    expect(folio.payments).toMatchObject([
      { invoiceId: invoice.id, method: 'invoice', status: 'paid', paidAmount: NIGHT },
    ]);
    expect(folio.totals).toMatchObject({ paid: NIGHT, balance: 0 });
    // Paid in full, a stay's folio stays open for what the guest adds before checkout.
    expect(folio.status).toBe('open');
  });

  it('ends paid when core says so before payment.request has its answer', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folioId = await stayingFolio(client);
    const core = holdAnswer(org, 'createInvoice');
    const asking = client.payment.request({ folioId });

    await core.asked;

    // The guest pays while the answer to createInvoice is still on its way.
    const invoiceId = payableInvoices(org)[0]?.id ?? '';

    payInvoice(org, invoiceId);
    await expect(deliver(org, 'core.payment.paid', about(invoiceId))).resolves.toBe(204);

    core.release();

    await expect(asking).resolves.toMatchObject({ invoiceId, status: 'paid' });

    const folio = await client.folio.get({ id: folioId });

    expect(folio.payments).toMatchObject([{ invoiceId, status: 'paid', paidAmount: NIGHT }]);
    expect(folio.totals).toMatchObject({ paid: NIGHT, balance: 0 });
  });

  it('keeps a refund when the older "paid" answer arrives after it', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folioId = await stayingFolio(client);
    const invoiceId = (await client.payment.request({ folioId })).invoiceId ?? '';

    payInvoice(org, invoiceId);

    // The first delivery reads the invoice as paid; that answer is slow.
    const core = holdAnswer(org, 'getInvoice');
    const first = deliver(org, 'core.payment.paid', about(invoiceId));

    await core.asked;

    // Meanwhile core refunds it in full and says so; this one is applied at once.
    await fakeCore.forOrg(org).payments.refund({ id: invoiceId, reason: 'Disputed' });
    await expect(deliver(org, 'core.payment.refunded', about(invoiceId))).resolves.toBe(204);

    const refunded = { status: 'refunded', paidAmount: NIGHT, refundedAmount: NIGHT };

    expect((await client.folio.get({ id: folioId })).payments).toMatchObject([refunded]);

    core.release();
    await expect(first).resolves.toBe(204);

    const folio = await client.folio.get({ id: folioId });

    expect(folio.payments).toMatchObject([refunded]);
    expect(folio.totals).toMatchObject({ paid: NIGHT, refunded: NIGHT, balance: NIGHT });
  });

  it('reopens a closed folio when its payment is refunded in full', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { folioId, paymentId } = await paidFolio(org, client);

    await client.folio.setClosed({ id: folioId, closed: true });

    await expect(client.payment.refund({ paymentId, reason: 'Wrong card' })).resolves.toMatchObject(
      { status: 'refunded', refundedAmount: NIGHT },
    );

    const folio = await client.folio.get({ id: folioId });

    expect(folio.status).toBe('open');
    expect(folio.totals).toMatchObject({ paid: NIGHT, refunded: NIGHT, balance: NIGHT });
  });
});
