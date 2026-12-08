import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { setRate } from '#/test/fake-rates.ts';
import { type Client, clientAs, guest, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';

const stayingFolio = async (client: Client, cashCurrencies: string[] = ['USD']) => {
  const place = await hotel(client);

  await client.settings.update({ propertyId: place.property.id, cashCurrencies });

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 2),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: reservation.id });

  return (await client.reservation.get({ id: reservation.id })).folio.id;
};

/** A tugrik folio of two nights (₮2,000) at a hotel that takes dollars at 3,450. */
const dollarFolio = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const folioId = await stayingFolio(client);

  setRate(org, 'USD', 3450);

  return { org, client, folioId };
};

describe('foreign cash payments', () => {
  it('records dollars on a tugrik folio', async () => {
    const { client, folioId } = await dollarFolio();

    const payment = await client.payment.record({
      folioId,
      method: 'cash',
      currency: 'USD',
      amount: 50,
    });

    expect(payment).toMatchObject({
      amount: 172_500,
      paidAmount: 172_500,
      currency: 'USD',
      foreignAmount: 50,
      rate: 3450,
      changeGiven: 0,
    });
    await expect(client.folio.get({ id: folioId })).resolves.toMatchObject({
      totals: { paid: 172_500, balance: 2 * NIGHT - 172_500 },
    });
  });

  it('gives change in tugrik and counts both currencies on the shift', async () => {
    const { client, folioId } = await dollarFolio();
    const { propertyId } = await client.folio.get({ id: folioId });

    await client.settings.update({ propertyId, cashShifts: true });
    const drawer = await client.drawer.add({ propertyId, name: 'Front desk' });
    await client.shift.open({
      propertyId,
      drawerId: drawer.id,
      counted: 200_000,
      foreign: [{ currency: 'USD', counted: 0 }],
      reason: 'Change float',
    });

    // $1 is ₮3,450 on a ₮2,000 bill: ₮1,450 goes back.
    const payment = await client.payment.record({
      folioId,
      method: 'cash',
      currency: 'USD',
      amount: 100,
      change: 145_000,
    });

    expect(payment).toMatchObject({ amount: 2 * NIGHT, foreignAmount: 100, changeGiven: 145_000 });
    await expect(client.folio.get({ id: folioId })).resolves.toMatchObject({
      totals: { balance: 0 },
    });

    const shift = await client.shift.current({ propertyId });

    expect(shift?.totals).toEqual(
      expect.arrayContaining([
        { method: 'cash', currency: 'USD', amount: 100 },
        { method: 'cash', currency: null, amount: -145_000 },
      ]),
    );
    expect(shift?.expectedCash).toBe(55_000);

    await client.payment.cancelRecorded({ paymentId: payment.id, reason: 'Wrong guest' });

    const removed = await client.shift.current({ propertyId });

    expect(removed?.totals).toEqual(
      expect.arrayContaining([
        { method: 'cash', currency: 'USD', amount: 0 },
        { method: 'cash', currency: null, amount: 0 },
      ]),
    );
    expect(removed?.expectedCash).toBe(200_000);
  });

  it('splits a bill between dollars and a card', async () => {
    const { client, folioId } = await dollarFolio();

    const dollars = await client.payment.record({
      folioId,
      method: 'cash',
      currency: 'USD',
      amount: 50,
    });

    await client.payment.record({ folioId, method: 'card', amount: 2 * NIGHT - dollars.amount });

    await expect(client.folio.get({ id: folioId })).resolves.toMatchObject({
      totals: { balance: 0 },
    });
  });

  it('records a payment in the folio currency as before', async () => {
    const { client, folioId } = await dollarFolio();

    await expect(
      client.payment.record({ folioId, method: 'cash', amount: NIGHT }),
    ).resolves.toMatchObject({ amount: NIGHT, currency: null, foreignAmount: null, rate: null });
  });

  it('refuses a foreign currency on anything but cash', async () => {
    const { client, folioId } = await dollarFolio();

    await expect(
      client.payment.record({ folioId, method: 'card', currency: 'USD', amount: 50 }),
    ).rejects.toMatchObject({ code: 'FOREIGN_CASH_ONLY' });
  });

  it('refuses change worth the whole payment', async () => {
    const { client, folioId } = await dollarFolio();

    await expect(
      client.payment.record({
        folioId,
        method: 'cash',
        currency: 'USD',
        amount: 50,
        change: 172_500,
      }),
    ).rejects.toMatchObject({ code: 'CHANGE_TOO_MUCH', data: { max: 172_499 } });
  });

  it('refuses dollars when core has no rate for today, and records nothing', async () => {
    const { org, client, folioId } = await dollarFolio();

    setRate(org, 'USD', null);

    await expect(
      client.payment.record({ folioId, method: 'cash', currency: 'USD', amount: 50 }),
    ).rejects.toMatchObject({ code: 'NO_EXCHANGE_RATE' });
    expect((await client.folio.get({ id: folioId })).payments).toHaveLength(0);
  });

  it('keeps the first rate when the same payment is pressed twice', async () => {
    const { org, client, folioId } = await dollarFolio();

    const press = {
      folioId,
      method: 'cash' as const,
      currency: 'USD',
      amount: 50,
      idempotencyKey: 'press-0001',
    };

    const first = await client.payment.record(press);

    setRate(org, 'USD', 3500);

    await expect(client.payment.record(press)).resolves.toMatchObject({
      id: first.id,
      rate: 3450,
      amount: 172_500,
    });
    expect((await client.folio.get({ id: folioId })).payments).toHaveLength(1);
  });
});

describe('foreign cash refunds', () => {
  it("refunds dollars at the payment's rate and takes them off the shift", async () => {
    const { client, folioId } = await dollarFolio();
    const { propertyId } = await client.folio.get({ id: folioId });

    await client.settings.update({ propertyId, cashShifts: true });
    const drawer = await client.drawer.add({ propertyId, name: 'Front desk' });

    await client.shift.open({
      propertyId,
      drawerId: drawer.id,
      counted: 0,
      foreign: [{ currency: 'USD', counted: 0 }],
    });

    const payment = await client.payment.record({
      folioId,
      method: 'cash',
      currency: 'USD',
      amount: 10_000,
    });

    await expect(
      client.payment.refundRecorded({ paymentId: payment.id, amount: 4000, reason: 'Overpaid' }),
    ).resolves.toMatchObject({
      foreignRefunded: 4000,
      refundedAmount: 13_800_000,
      status: 'paid',
    });

    const shift = await client.shift.current({ propertyId });

    expect(shift?.totals).toEqual([{ method: 'cash', currency: 'USD', amount: 6000 }]);
  });

  it('refunds the rest exactly', async () => {
    const { org, client, folioId } = await dollarFolio();

    setRate(org, 'USD', 3450.123);

    const payment = await client.payment.record({
      folioId,
      method: 'cash',
      currency: 'USD',
      amount: 10_000,
    });

    await client.payment.refundRecorded({ paymentId: payment.id, amount: 3333, reason: 'Part' });

    await expect(
      client.payment.refundRecorded({ paymentId: payment.id, amount: 6667, reason: 'Rest' }),
    ).resolves.toMatchObject({
      foreignRefunded: 10_000,
      refundedAmount: payment.paidAmount,
      status: 'refunded',
    });
  });

  it('refuses more dollars than the payment holds, in dollars', async () => {
    const { client, folioId } = await dollarFolio();

    const payment = await client.payment.record({
      folioId,
      method: 'cash',
      currency: 'USD',
      amount: 10_000,
    });

    await expect(
      client.payment.refundRecorded({ paymentId: payment.id, amount: 10_001, reason: 'Too much' }),
    ).rejects.toMatchObject({ code: 'REFUND_TOO_MUCH', data: { left: 10_000, currency: 'USD' } });
  });

  it('hands dollars back only in cash', async () => {
    const { client, folioId } = await dollarFolio();

    const payment = await client.payment.record({
      folioId,
      method: 'cash',
      currency: 'USD',
      amount: 10_000,
    });

    await expect(
      client.payment.refundRecorded({
        paymentId: payment.id,
        amount: 1000,
        reason: 'Card',
        method: 'card',
      }),
    ).rejects.toMatchObject({ code: 'FOREIGN_CASH_ONLY' });
  });

  it('refunds no more than the folio kept of a payment with change', async () => {
    const { client, folioId } = await dollarFolio();

    // $1 (₮3,450) on a ₮2,000 bill, ₮1,450 back: the folio kept ₮2,000, which is 57 cents.
    const payment = await client.payment.record({
      folioId,
      method: 'cash',
      currency: 'USD',
      amount: 100,
      change: 145_000,
    });

    await expect(
      client.payment.refundRecorded({ paymentId: payment.id, amount: 100, reason: 'Left early' }),
    ).rejects.toMatchObject({ code: 'REFUND_TOO_MUCH', data: { left: 57, currency: 'USD' } });

    await expect(
      client.payment.refundRecorded({ paymentId: payment.id, amount: 57, reason: 'Left early' }),
    ).resolves.toMatchObject({
      foreignRefunded: 57,
      refundedAmount: 2 * NIGHT,
      status: 'refunded',
    });
  });
});

describe('foreign cash quote', () => {
  it("converts dollars at core's rate for the day", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folioId = await stayingFolio(client);

    setRate(org, 'USD', 3450);

    expect(await client.payment.quote({ folioId, currency: 'USD', amount: 10_000 })).toEqual({
      currency: 'USD',
      amount: 10_000,
      rate: 3450,
      converted: 34_500_000,
    });
  });

  it('converts a currency with no minor unit', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folioId = await stayingFolio(client, ['JPY']);

    setRate(org, 'JPY', 23.5);

    expect(await client.payment.quote({ folioId, currency: 'JPY', amount: 1000 })).toMatchObject({
      converted: 2_350_000,
    });
  });

  it('refuses when core has no rate for today', async () => {
    const client = clientAs(newOrg());
    const folioId = await stayingFolio(client);

    await expect(
      client.payment.quote({ folioId, currency: 'USD', amount: 10_000 }),
    ).rejects.toMatchObject({ code: 'NO_EXCHANGE_RATE', data: { currency: 'USD' } });
  });

  it('refuses a currency the property does not take', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folioId = await stayingFolio(client);

    setRate(org, 'EUR', 3700);

    await expect(
      client.payment.quote({ folioId, currency: 'EUR', amount: 10_000 }),
    ).rejects.toMatchObject({ code: 'CURRENCY_OFF', data: { currency: 'EUR' } });
  });

  it('refuses a member who may only view folios, for the quote and the payment', async () => {
    const { org, folioId } = await dollarFolio();
    const viewer = clientAs(org, [PERMISSIONS.folioView]);

    await expect(
      viewer.payment.quote({ folioId, currency: 'USD', amount: 10_000 }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(
      viewer.payment.record({ folioId, method: 'cash', currency: 'USD', amount: 10_000 }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });
});
