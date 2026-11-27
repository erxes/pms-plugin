import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { createApp } from '#/server.ts';
import { auditsOf, closed, reasonsOf, settle, setup } from '#/test/folio.ts';
import { NIGHT } from '#/test/helpers.ts';
import { fakeCoreSessions } from '#/test/session.ts';

// What each payment on a folio, and closing it, says, refuses and leaves on record.

describe('payments taken at the desk', () => {
  it('asks the gateway for no more than is due, on an open folio', async () => {
    const { client, folio } = await setup();

    await expect(
      client.payment.request({ folioId: folio.id, amount: NIGHT + 1 }),
    ).rejects.toMatchObject({
      code: 'NOTHING_DUE',
      message: 'That is more than what is left to pay',
      data: { due: NIGHT },
    });
    await expect(
      client.payment.request({ folioId: folio.id, amount: NIGHT }),
    ).resolves.toMatchObject({ amount: NIGHT });

    await settle(client, folio.id);
    await expect(client.payment.request({ folioId: folio.id })).rejects.toMatchObject(
      closed(folio.number),
    );
    await client.folio.setClosed({ id: folio.id, closed: false });
    await expect(client.payment.request({ folioId: folio.id })).rejects.toMatchObject({
      code: 'NOTHING_DUE',
      data: { due: 0 },
    });
  });

  it('records cash with what it was, and keeps a stay folio open once paid', async () => {
    const { org, client, folio } = await setup();

    const cash = await client.payment.record({
      folioId: folio.id,
      method: 'bank_transfer',
      amount: NIGHT,
      reference: 'TX-1',
    });

    expect(cash).toMatchObject({ method: 'bank_transfer', paidAmount: NIGHT, status: 'paid' });
    await expect(client.folio.get({ id: folio.id })).resolves.toMatchObject({
      status: 'open',
      totals: { balance: 0 },
    });
    await expect(reasonsOf(org, folio.id)).resolves.toMatchObject([
      { reason: 'Payment recorded (bank transfer)' },
    ]);
    await expect(auditsOf(org, 'pms.folio.payment_recorded')).resolves.toEqual([
      {
        action: 'pms.folio.payment_recorded',
        targetType: 'folio',
        targetId: folio.id,
        changes: { method: 'bank_transfer', amount: NIGHT, reference: 'TX-1' },
      },
    ]);
  });

  it('removes a recorded payment once, and never a gateway one', async () => {
    const { org, client, folio } = await setup();
    const cash = await client.payment.record({ folioId: folio.id, method: 'cash', amount: 5_000 });
    const online = await client.payment.request({ folioId: folio.id, amount: 1_000 });

    await expect(
      client.payment.cancelRecorded({ paymentId: online.id, reason: 'Wrong' }),
    ).rejects.toMatchObject({
      code: 'USE_REFUND',
      message: 'A gateway payment is refunded, not removed',
    });
    await expect(
      client.payment.refundRecorded({ paymentId: online.id, amount: 1, reason: 'Wrong' }),
    ).rejects.toMatchObject({
      code: 'USE_REFUND',
      message: 'A gateway payment is refunded through the gateway',
    });

    await client.payment.cancelRecorded({ paymentId: cash.id, reason: 'Typo' });
    await expect(
      client.payment.refundRecorded({ paymentId: cash.id, amount: 1, reason: 'Again' }),
    ).rejects.toMatchObject({
      code: 'WRONG_STATUS',
      message: 'Only a paid payment can be refunded',
      data: { status: 'cancelled' },
    });
    await expect(reasonsOf(org, folio.id)).resolves.toMatchObject([
      { reason: 'Payment recorded (cash)' },
      { reason: 'Recorded payment removed: Typo' },
    ]);
    await expect(auditsOf(org, 'pms.folio.payment_removed')).resolves.toEqual([
      {
        action: 'pms.folio.payment_removed',
        targetType: 'folio',
        targetId: folio.id,
        changes: { paymentId: cash.id, amount: 5_000, reason: 'Typo' },
      },
    ]);
  });

  it('refunds no more than a payment holds, part by part', async () => {
    const { org, client, folio } = await setup();
    const card = await client.payment.record({ folioId: folio.id, method: 'card', amount: 5_000 });

    await client.payment.refundRecorded({ paymentId: card.id, amount: 2_000, reason: 'Spa' });
    await expect(
      client.payment.refundRecorded({ paymentId: card.id, amount: 3_001, reason: 'More' }),
    ).rejects.toMatchObject({
      code: 'REFUND_TOO_MUCH',
      message: 'That is more than this payment holds',
      data: { left: 3_000 },
    });
    await expect(
      client.payment.refundRecorded({ paymentId: card.id, amount: 3_000, reason: 'Rest' }),
    ).resolves.toMatchObject({ refundedAmount: 5_000 });
    await expect(reasonsOf(org, folio.id)).resolves.toMatchObject([
      { reason: 'Payment recorded (card)' },
      { reason: 'Payment refunded: Spa' },
      { reason: 'Payment refunded: Rest' },
    ]);
    await expect(auditsOf(org, 'pms.folio.payment_refunded')).resolves.toMatchObject([
      {
        targetType: 'folio',
        targetId: folio.id,
        changes: { paymentId: card.id, method: 'card', amount: 2_000, reason: 'Spa' },
      },
      { changes: { amount: 3_000, reason: 'Rest' } },
    ]);
  });

  it('touches no payment of a closed folio', async () => {
    const { client, folio } = await setup();
    const cash = await client.payment.record({ folioId: folio.id, method: 'cash', amount: NIGHT });

    await client.folio.setClosed({ id: folio.id, closed: true });
    await expect(
      client.payment.cancelRecorded({ paymentId: cash.id, reason: 'Typo' }),
    ).rejects.toMatchObject(closed(folio.number));
    await expect(
      client.payment.refundRecorded({ paymentId: cash.id, amount: 1, reason: 'Typo' }),
    ).rejects.toMatchObject(closed(folio.number));
    await expect(
      client.payment.record({ folioId: folio.id, method: 'cash', amount: 1 }),
    ).rejects.toMatchObject(closed(folio.number));
    expect((await client.folio.get({ id: folio.id })).payments).toHaveLength(1);
  });
});

describe('closing a folio', () => {
  it('closes and reopens with its balance on record', async () => {
    const { org, client, folio } = await setup();

    await settle(client, folio.id);
    await client.folio.setClosed({ id: folio.id, closed: false });
    await expect(
      auditsOf(org, 'pms.folio.closed').then((entries) => entries.map(({ changes }) => changes)),
    ).resolves.toEqual([{ balance: 0 }]);
    await expect(auditsOf(org, 'pms.folio.reopened')).resolves.toEqual([
      {
        action: 'pms.folio.reopened',
        targetType: 'folio',
        targetId: folio.id,
        changes: { balance: 0 },
      },
    ]);
  });
});

describe('a gateway payment', () => {
  let base = '';
  let server: ReturnType<ReturnType<typeof createApp>['listen']>;

  beforeAll(async () => {
    await new Promise<void>((resolve) => {
      server = createApp().listen(0, () => resolve());
    });
    const address = server.address();

    if (!address || typeof address === 'string') throw new Error('not listening on a port');
    base = `http://127.0.0.1:${address.port}`;
  });

  afterAll(() => {
    server.close();
  });

  it('is not one the desk records by hand', async () => {
    const { org, folio } = await setup();
    const token = await (await fakeCoreSessions())(org, 'user-1', [PERMISSIONS.paymentManage]);

    const response = await fetch(`${base}/api/v1/payment/record`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ folioId: folio.id, method: 'invoice', amount: 1 }),
    });

    expect(response.status).toBe(400);
  });
});
