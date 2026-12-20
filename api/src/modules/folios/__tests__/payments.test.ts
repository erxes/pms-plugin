import { describe, expect, it } from 'vite-plus/test';
import { holdInvoices, payableInvoices, payInvoice } from '#/test/fake-payments.ts';
import {
  type Client,
  clientAs,
  eventsOf,
  guest,
  hotel,
  newOrg,
  NIGHT,
  stayOf,
} from '#/test/helpers.ts';

const stayingFolio = async (client: Client) => {
  const place = await hotel(client);

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 2),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: reservation.id });

  return (await client.reservation.get({ id: reservation.id })).folio.id;
};

describe('payment requests', () => {
  it('asks for one invoice when the desk presses Ask for payment twice at once', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folioId = await stayingFolio(client);

    holdInvoices(org, 2);

    const answers = await Promise.all(
      [1, 2].map(() => client.payment.request({ folioId, amount: NIGHT })),
    );

    const { payments } = await client.folio.get({ id: folioId });

    expect(new Set(answers.map((answer) => answer.invoiceId)).size).toBe(1);
    expect(payments.map((payment) => payment.invoiceId)).toEqual([answers[0]?.invoiceId]);
    expect(payableInvoices(org)).toHaveLength(1);
  });

  it('asks for a new invoice once the first one is on the folio', async () => {
    const client = clientAs(newOrg());
    const folioId = await stayingFolio(client);

    const first = await client.payment.request({ folioId, amount: NIGHT });
    const second = await client.payment.request({ folioId, amount: NIGHT });

    expect(second.invoiceId).not.toBe(first.invoiceId);
    await expect(client.folio.get({ id: folioId })).resolves.toMatchObject({
      payments: [{ amount: NIGHT }, { amount: NIGHT }],
    });
  });

  it('lets only a member who manages payments refresh one from core', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folioId = await stayingFolio(client);
    const asked = await client.payment.request({ folioId });

    payInvoice(org, asked.invoiceId ?? '');

    await expect(
      clientAs(org, ['pms.folio.view']).payment.refresh({ paymentId: asked.id }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED', data: { permission: 'pms.payment.manage' } });
    await expect(client.folio.get({ id: folioId })).resolves.toMatchObject({
      payments: [{ status: 'pending' }],
      totals: { paid: 0 },
    });

    await expect(client.payment.refresh({ paymentId: asked.id })).resolves.toMatchObject({
      status: 'paid',
      paidAmount: 2 * NIGHT,
    });
  });
});

describe('recorded payments', () => {
  it('records a payment once when its idempotency key is sent twice at once, and again later', async () => {
    const client = clientAs(newOrg());
    const folioId = await stayingFolio(client);

    const cash = {
      folioId,
      method: 'cash' as const,
      amount: NIGHT,
      idempotencyKey: 'till-7-0001',
    };

    const [first, second] = await Promise.all([
      client.payment.record(cash),
      client.payment.record(cash),
    ]);

    const third = await client.payment.record(cash);

    expect([second.id, third.id]).toEqual([first.id, first.id]);
    await expect(client.folio.get({ id: folioId })).resolves.toMatchObject({
      payments: [{ id: first.id, status: 'paid' }],
      totals: { paid: NIGHT, balance: NIGHT },
    });

    // Another key is another payment.
    await client.payment.record({ ...cash, idempotencyKey: 'till-7-0002' });

    await expect(client.folio.get({ id: folioId })).resolves.toMatchObject({
      totals: { paid: 2 * NIGHT, balance: 0 },
    });
  });

  it('removes a recorded payment once', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folioId = await stayingFolio(client);
    const payment = await client.payment.record({ folioId, method: 'cash', amount: NIGHT });
    const remove = { paymentId: payment.id, reason: 'Entered twice' };

    const removals = async () =>
      (await eventsOf(org)).filter(
        (event) =>
          event.type === 'pms.folio.balance_changed' &&
          event.payload.reason === 'Recorded payment removed: Entered twice',
      ).length;

    await expect(client.payment.cancelRecorded(remove)).resolves.toMatchObject({
      status: 'cancelled',
    });
    await expect(client.payment.cancelRecorded(remove)).rejects.toMatchObject({
      code: 'WRONG_STATUS',
      data: { status: 'cancelled' },
    });

    expect(await removals()).toBe(1);
    await expect(client.folio.get({ id: folioId })).resolves.toMatchObject({
      totals: { paid: 0, balance: 2 * NIGHT },
    });
  });
});

describe('refunds of recorded payments', () => {
  it('hands back what a guest overpaid in cash, at most what the payment holds, and keeps it', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folioId = await stayingFolio(client);
    const cash = await client.payment.record({ folioId, method: 'cash', amount: 3 * NIGHT });

    await expect(client.folio.get({ id: folioId })).resolves.toMatchObject({
      totals: { balance: -NIGHT },
    });

    await expect(
      client.payment.refundRecorded({ paymentId: cash.id, amount: 4 * NIGHT, reason: 'Change' }),
    ).rejects.toMatchObject({ code: 'REFUND_TOO_MUCH', data: { left: 3 * NIGHT } });

    await expect(
      client.payment.refundRecorded({ paymentId: cash.id, amount: NIGHT, reason: 'Overpaid' }),
    ).resolves.toMatchObject({ status: 'paid', paidAmount: 3 * NIGHT, refundedAmount: NIGHT });
    await expect(client.folio.get({ id: folioId })).resolves.toMatchObject({
      totals: { paid: 3 * NIGHT, refunded: NIGHT, balance: 0 },
    });

    const refunds = (await eventsOf(org)).filter(
      (event) => event.type === 'pms.folio.payment_refunded',
    );

    expect(refunds.map((event) => event.payload.refunded)).toEqual([NIGHT]);

    // The refund stays on the record: the payment can no longer be removed.
    await expect(
      client.payment.cancelRecorded({ paymentId: cash.id, reason: 'Entered twice' }),
    ).rejects.toMatchObject({ code: 'HAS_REFUNDS' });

    await expect(
      client.payment.refundRecorded({ paymentId: cash.id, amount: 2 * NIGHT, reason: 'Left' }),
    ).resolves.toMatchObject({ status: 'refunded', refundedAmount: 3 * NIGHT });
    await expect(client.folio.get({ id: folioId })).resolves.toMatchObject({
      totals: { balance: 2 * NIGHT },
    });
  });

  it('closes a departed guest’s folio once a refund or a payment brings it to zero', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);

    const departed = async (room: number) => {
      const reservation = await client.reservation.create({
        ...stayOf(place, 0, 1),
        roomId: place.rooms[room]?.id,
        guests: [guest],
        confirm: true,
      });

      const stay = await client.stay.checkIn({ reservationId: reservation.id });

      return { stay, folioId: (await client.reservation.get({ id: reservation.id })).folio.id };
    };

    const credit = await departed(0);

    const cash = await client.payment.record({
      folioId: credit.folioId,
      method: 'cash',
      amount: 2 * NIGHT,
    });

    await client.stay.checkOut({ id: credit.stay.id });
    await expect(client.folio.get({ id: credit.folioId })).resolves.toMatchObject({
      status: 'open',
      totals: { balance: -NIGHT },
    });

    await client.payment.refundRecorded({ paymentId: cash.id, amount: NIGHT, reason: 'Overpaid' });
    await expect(client.folio.get({ id: credit.folioId })).resolves.toMatchObject({
      status: 'closed',
      totals: { balance: 0 },
    });

    const owing = await departed(1);

    await client.stay.checkOut({ id: owing.stay.id, leaveBalance: true });
    await client.payment.record({ folioId: owing.folioId, method: 'cash', amount: NIGHT });
    await expect(client.folio.get({ id: owing.folioId })).resolves.toMatchObject({
      status: 'closed',
      totals: { balance: 0 },
    });
  });

  it('leaves a gateway payment to the gateway, another organisation and a viewer out', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folioId = await stayingFolio(client);
    const asked = await client.payment.request({ folioId });
    const cash = await client.payment.record({ folioId, method: 'cash', amount: NIGHT });
    const refund = { paymentId: cash.id, amount: NIGHT, reason: 'Overpaid' };

    payInvoice(org, asked.invoiceId ?? '');
    await client.payment.refresh({ paymentId: asked.id });

    await expect(
      client.payment.refundRecorded({ ...refund, paymentId: asked.id }),
    ).rejects.toMatchObject({ code: 'USE_REFUND' });
    await expect(clientAs(newOrg()).payment.refundRecorded(refund)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      clientAs(org, ['pms.folio.view']).payment.refundRecorded(refund),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED', data: { permission: 'pms.payment.manage' } });
    await expect(client.folio.get({ id: folioId })).resolves.toMatchObject({
      totals: { refunded: 0 },
    });
  });
});
