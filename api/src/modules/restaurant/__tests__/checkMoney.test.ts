import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { clientAs, eventsOf, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

/** A restaurant with no tax, soup at 10 000 and tea at 2 000, and a guest in room 101. */
const restaurant = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client);
  const outlet = await client.outlet.create({ propertyId: place.property.id, name: 'Restaurant' });
  const soup = await client.outlet.addItem({ outletId: outlet.id, name: 'Soup', price: 10_000_00 });
  const tea = await client.outlet.addItem({ outletId: outlet.id, name: 'Tea', price: 2_000_00 });

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 2),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: reservation.id });

  const withLines = async (itemIds: string[]) => {
    const check = await client.check.open({ outletId: outlet.id });

    for (const itemId of itemIds) await client.check.addLine({ checkId: check.id, itemId });

    return check;
  };

  return { org, client, place, soup, tea, reservation, withLines };
};

describe('a discount', () => {
  it('takes up to 100 percent, more than nothing, and none clears it', async () => {
    const { client, soup, withLines } = await restaurant();
    const { id } = await withLines([soup.id]);

    await expect(client.check.discount({ id, kind: 'percent', value: 101 })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      data: { issues: [{ path: ['value'], message: 'A percent is up to 100' }] },
    });
    await expect(client.check.discount({ id, kind: 'amount', value: 0 })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      data: { issues: [{ path: ['value'], message: 'Enter the discount' }] },
    });
    await expect(
      client.check.discount({ id, kind: 'percent', value: 100, reason: 'Comp' }),
    ).resolves.toMatchObject({ discountKind: 'percent', discountValue: 100, total: 0 });
    await expect(
      client.check.discount({ id, kind: null, value: 0, reason: 'Ignored' }),
    ).resolves.toMatchObject({
      discountKind: null,
      discountValue: 0,
      discountReason: '',
      total: 10_000_00,
    });
  });
});

describe('billing a check', () => {
  it('posts its lines and its discount, serves what was not sent, and says so', async () => {
    const { org, client, soup, tea, withLines } = await restaurant();
    const check = await withLines([soup.id]);

    await client.check.send({ id: check.id });
    await client.check.addLine({ checkId: check.id, itemId: tea.id });
    await client.check.discount({ id: check.id, kind: 'amount', value: 1_000_00 });

    const billed = await client.check.bill({ id: check.id });
    const folio = await client.folio.get({ id: billed.folioId ?? '' });

    expect(
      folio.items
        .map(({ description, amount }) => ({ description, amount }))
        .toSorted((a, b) => a.description.localeCompare(b.description)),
    ).toEqual([
      { description: 'Discount', amount: -1_000_00 },
      { description: 'Soup', amount: 10_000_00 },
      { description: 'Tea', amount: 2_000_00 },
    ]);
    await expect(client.check.get({ id: check.id })).resolves.toMatchObject({
      status: 'closed',
      lines: [{ status: 'sent' }, { status: 'served' }],
      paid: 0,
      balance: 11_000_00,
    });

    const charged = (await eventsOf(org)).filter(
      (event) => event.type === 'pms.folio.balance_changed' && event.entity_id === folio.id,
    );

    expect(charged.map((event) => event.summary)).toEqual([
      `Folio ${folio.number}: Check ${check.number} charged`,
    ]);

    const plain = await withLines([tea.id]);
    const { folioId } = await client.check.bill({ id: plain.id });
    const { items } = await client.folio.get({ id: folioId ?? '' });

    expect(items.map(({ description }) => description)).toEqual(['Tea']);
  });

  it('shows what its folio was paid, less what went back', async () => {
    const { client, soup, withLines } = await restaurant();
    const check = await withLines([soup.id]);
    const pay = { id: check.id, payments: [{ method: 'cash' as const, amount: 4_000_00 }] };

    await client.check.pay({ ...pay, idempotencyKey: 'pay-key-1' });
    // The same press again finds its payment and pays nothing more.
    await client.check.pay({ ...pay, idempotencyKey: 'pay-key-1' });

    const { folioId } = await client.check.get({ id: check.id });
    const [payment] = (await client.folio.get({ id: folioId ?? '' })).payments;

    await client.payment.refundRecorded({
      paymentId: payment?.id ?? '',
      amount: 1_000_00,
      reason: 'Overpaid',
    });
    await expect(client.check.get({ id: check.id })).resolves.toMatchObject({
      paid: 3_000_00,
      balance: 7_000_00,
    });
  });
});

describe('paying a check', () => {
  it('pay returns the ids it recorded', async () => {
    const { client, soup, withLines } = await restaurant();
    const check = await withLines([soup.id]);

    const pay = {
      id: check.id,
      payments: [
        { method: 'cash' as const, amount: 6_000_00 },
        { method: 'card' as const, amount: 4_000_00 },
      ],
      idempotencyKey: 'split-key',
    };

    const paid = await client.check.pay(pay);
    const { payments } = await client.folio.get({ id: paid.folioId ?? '' });

    expect(paid.paymentIds).toHaveLength(2);
    expect(paid.paymentIds).toEqual(
      ['cash', 'card'].map((method) => payments.find((each) => each.method === method)?.id),
    );
    // One confirmation, one receipt for both.
    expect(new Set(payments.map(({ receiptGroupId }) => receiptGroupId)).size).toBe(1);

    // The same press again records nothing and names the same payments.
    const again = await client.check.pay(pay);

    expect(again.paymentIds).toEqual(paid.paymentIds);
    expect((await client.folio.get({ id: paid.folioId ?? '' })).payments).toHaveLength(2);
  });
});

describe('charging a check to a room', () => {
  it('leaves what it was paid to the stay, and takes no payment of its own', async () => {
    const { client, soup, reservation, withLines } = await restaurant();
    const check = await withLines([soup.id]);

    await client.check.chargeToRoom({ id: check.id, reservationId: reservation.id });
    await expect(client.check.get({ id: check.id })).resolves.toMatchObject({
      status: 'closed',
      reservationId: reservation.id,
      paid: null,
      balance: null,
    });
    await expect(
      client.check.pay({
        id: check.id,
        payments: [{ method: 'cash', amount: 1_00 }],
        idempotencyKey: 'room-pay',
      }),
    ).rejects.toMatchObject({
      code: 'WRONG_STATUS',
      message: `Check ${check.number} is closed`,
      data: { status: 'closed' },
    });
  });

  it('only at the stay’s property, in its currency', async () => {
    const { org, client, soup, reservation, withLines } = await restaurant();
    const elsewhere = await hotel(client);
    const away = clientAs(org);
    const bar = await away.outlet.create({ propertyId: elsewhere.property.id, name: 'Bar' });
    const beer = await away.outlet.addItem({ outletId: bar.id, name: 'Beer', price: 5_000_00 });
    const there = await away.check.open({ outletId: bar.id });

    await away.check.addLine({ checkId: there.id, itemId: beer.id });
    await expect(
      client.check.chargeToRoom({ id: there.id, reservationId: reservation.id }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'No such reservation',
      data: { record: 'reservation' },
    });

    const check = await withLines([soup.id]);

    await withOrg(org, (tx) =>
      tx.execute(
        sql`update pms_folios set currency = 'USD' where reservation_id = ${reservation.id}`,
      ),
    );
    await expect(
      client.check.chargeToRoom({ id: check.id, reservationId: reservation.id }),
    ).rejects.toMatchObject({
      code: 'CURRENCY_MISMATCH',
      message: `Check ${check.number} is in MNT, the folio in USD`,
      data: { currency: 'USD' },
    });
  });
});

it('keeps the closed restaurant total when two payers share a check line', async () => {
  const { client, soup, reservation, withLines } = await restaurant();
  const check = await withLines([soup.id]);
  await client.check.chargeToRoom({ id: check.id, reservationId: reservation.id });
  const { folio } = await client.reservation.get({ id: reservation.id });
  const split = await client.folio.openSplit({ id: folio.id, name: 'Second guest' });
  const { items } = await client.folio.get({ id: folio.id });
  const line = items.find((item) => item.sourceType === 'check_line');
  await client.folio.transfer({
    itemId: line?.id ?? '',
    toFolioId: split.id,
    amount: 4000_00,
    expectedAmount: 10000_00,
  });
  await expect(client.check.get({ id: check.id })).resolves.toMatchObject({
    status: 'closed',
    total: 10000_00,
  });
});
