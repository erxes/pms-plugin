import { describe, expect, it } from 'vite-plus/test';
import { type Client, clientAs, type Hotel, hotel, newOrg, NIGHT } from '#/test/helpers.ts';
import { servedApp, websiteCaller, websiteKey } from '#/test/website.ts';
import { Booked, depositPlan, guest, Hold, holdFor } from '#/test/booking.ts';
import { todayIn } from '#/lib/dates.ts';

const address = servedApp();
const call = websiteCaller(address);

const account = { bankCode: '050000', accountNumber: '5012345678', recipient: 'Khan Hotel LLC' };

const KHAN = { code: '050000', name: 'Khan Bank', nameMn: 'Хаан банк' };

const offerTransfer = (client: Client, place: Hotel) =>
  client.property.setBankTransfer({ propertyId: place.property.id, on: true, ...account });

const bookByTransfer = async (key: string, place: Hotel, ratePlanId: string, tag: string) => {
  const hold = Hold.parse((await call('/holds', key, holdFor(place, `hold-${tag}`))).body);

  return call('/reservations', key, {
    holdId: hold.id,
    ratePlanId,
    adults: 2,
    guest,
    payBy: 'bank_transfer',
    idempotencyKey: `reserve-${tag}`,
  });
};

describe('bank transfer on the website', () => {
  it('lists the property’s account only while it is on and the desk records transfers', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const key = await websiteKey(client, place.property.id);
    const details = async () => (await call(`/properties/${place.property.id}`, key)).body;

    expect(await details()).toMatchObject({ bankTransfer: null });

    await offerTransfer(client, place);

    expect(await details()).toMatchObject({
      bankTransfer: {
        bank: KHAN,
        accountNumber: account.accountNumber,
        recipient: account.recipient,
      },
    });

    await client.settings.update({
      propertyId: place.property.id,
      paymentMethods: ['cash', 'card', 'invoice'],
    });
    expect(await details()).toMatchObject({ bankTransfer: null });

    await client.settings.update({
      propertyId: place.property.id,
      paymentMethods: ['cash', 'bank_transfer'],
    });
    await client.property.setBankTransfer({ propertyId: place.property.id, on: false, ...account });
    expect(await details()).toMatchObject({ bankTransfer: null });
  });

  it('keeps a deposit booking unpaid with the amount and reference, until staff record the transfer', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const plan = await depositPlan(client, place, 30);
    const key = await websiteKey(client, place.property.id);
    const deposit = Math.round(2 * NIGHT * 0.3);

    await offerTransfer(client, place);

    const booked = await bookByTransfer(key, place, plan.id, 'transfer');
    const { number, code } = Booked.parse(booked.body);

    expect(booked.status).toBe(200);
    expect(booked.body).toMatchObject({
      status: 'pending',
      depositAmount: deposit,
      paid: 0,
      bankTransfer: {
        bank: KHAN,
        accountNumber: account.accountNumber,
        recipient: account.recipient,
        amount: deposit,
        reference: number,
      },
    });
    expect(
      (await call('/reservations/lookup', key, { code, email: guest.email })).body,
    ).toMatchObject({ status: 'pending', paid: 0 });

    const [listed] = (await client.reservation.list({ propertyId: place.property.id })).items;
    const reservation = await client.reservation.get({ id: listed?.id ?? '' });

    expect(reservation).toMatchObject({ status: 'pending', awaitingTransfer: true });

    // The money arrives: staff record it on the folio with the desk's Bank transfer method.
    await client.payment.record({
      folioId: reservation.folio.id,
      method: 'bank_transfer',
      amount: deposit,
      reference: number,
    });

    await expect(client.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      status: 'confirmed',
      awaitingTransfer: false,
    });
  });

  it('asks the whole stay when the rate plan takes no deposit', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const key = await websiteKey(client, place.property.id);

    await offerTransfer(client, place);

    const booked = await bookByTransfer(key, place, place.plan.id, 'whole-stay');

    expect(booked.body).toMatchObject({
      status: 'confirmed',
      paid: 0,
      bankTransfer: { amount: 2 * NIGHT, reference: Booked.parse(booked.body).number },
    });
  });

  it('matches the exact deposit once and returns other credits for review', async () => {
    const orgId = newOrg();
    const client = clientAs(orgId);
    const place = await hotel(client, 2);
    const plan = await depositPlan(client, place, 30);
    const key = await websiteKey(client, place.property.id);

    await offerTransfer(client, place);

    const { number } = Booked.parse((await bookByTransfer(key, place, plan.id, 'statement')).body);
    const [reservation] = (await client.reservation.list({ propertyId: place.property.id })).items;
    const amount = Math.round(2 * NIGHT * 0.3);

    const credit = {
      id: 'bank-17',
      amount,
      date: todayIn('Asia/Ulaanbaatar'),
      description: `Deposit ${number}`,
    };

    const input = {
      propertyId: place.property.id,
      bankCode: account.bankCode,
      accountNumber: account.accountNumber,
      currency: 'MNT',
      lines: [credit],
    };

    const reconcile = client.payment.reconcileBankTransfers;

    await expect(
      reconcile({ ...input, lines: [{ ...credit, amount: amount - 1 }] }),
    ).resolves.toMatchObject({
      recorded: 0,
      exceptions: [{ reason: 'amount_mismatch', expected: amount }],
    });
    await expect(
      reconcile({ ...input, lines: [credit, { ...credit, id: 'bank-18' }] }),
    ).resolves.toMatchObject({
      recorded: 0,
      exceptions: [{ reason: 'ambiguous_reference' }, { reason: 'ambiguous_reference' }],
    });
    await expect(
      reconcile({ ...input, lines: [{ ...credit, date: '2024-01-01T00:00:00+08:00' }] }),
    ).resolves.toMatchObject({ recorded: 0, exceptions: [{ reason: 'invalid_date' }] });
    await expect(
      reconcile({
        ...input,
        lines: [
          credit,
          { ...credit, id: 'other', description: `${number}9` },
          { ...credit, id: 'sender', description: `Deposit ХААНААС: 320000 ${number}` },
        ],
      }),
    ).resolves.toMatchObject({
      recorded: 1,
      known: 0,
      exceptions: [
        { id: 'other', reason: 'unknown_reference' },
        { id: 'sender', reason: 'unknown_reference' },
      ],
    });
    await expect(reconcile(input)).resolves.toEqual({ recorded: 0, known: 1, exceptions: [] });
    await expect(client.reservation.get({ id: reservation?.id ?? '' })).resolves.toMatchObject({
      status: 'confirmed',
      folio: { totals: { paid: amount } },
    });
    await expect(
      clientAs(orgId, ['pms.folio.view']).payment.reconcileBankTransfers(input),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(clientAs(newOrg()).payment.reconcileBankTransfers(input)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('refuses a bank-transfer booking where the property offers none, and books nothing', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const key = await websiteKey(client, place.property.id);

    const refused = await bookByTransfer(key, place, place.plan.id, 'not-offered');

    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ code: 'METHOD_OFF', data: { method: 'bank_transfer' } });
    expect((await client.reservation.list({ propertyId: place.property.id })).items).toHaveLength(
      0,
    );
  });

  it('answers an online booking with no transfer details', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const key = await websiteKey(client, place.property.id);
    const hold = Hold.parse((await call('/holds', key, holdFor(place, 'online-hold'))).body);

    await offerTransfer(client, place);

    const booked = await call('/reservations', key, {
      holdId: hold.id,
      ratePlanId: place.plan.id,
      guest,
      idempotencyKey: 'online-booking',
    });

    expect(booked.body).toMatchObject({ status: 'confirmed', bankTransfer: null });
  });
});
