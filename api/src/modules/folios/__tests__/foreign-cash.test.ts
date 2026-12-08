import { describe, expect, it } from 'vite-plus/test';
import { setRate } from '#/test/fake-rates.ts';
import { type Client, clientAs, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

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
});
