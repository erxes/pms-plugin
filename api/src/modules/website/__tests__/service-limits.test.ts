import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { addCustomer, addProduct } from '#/test/fake-core.ts';
import { clientAs, hotel, newOrg, stayOf } from '#/test/helpers.ts';
import { fakeCustomerTokens } from '#/test/session.ts';
import { sender, servedApp, websiteKey } from '#/test/website.ts';

const send = sender(servedApp());

let tokenFor: Awaited<ReturnType<typeof fakeCustomerTokens>>;

beforeAll(async () => {
  tokenFor = await fakeCustomerTokens();
});

/** A signed-in guest checked in at a hotel whose menu has a sixty-minute massage. */
const guestInHouse = async (service = 'Massage') => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client);
  const customer = addCustomer(org, { firstName: 'Saraa' });

  const key = await websiteKey(client, place.property.id);

  const token = await tokenFor(org, customer.id);

  const line = await client.service.create({
    propertyId: place.property.id,
    productId: (await addProduct(org, { name: service, kind: 'service', price: 8_000_000 })).id,
    durationMinutes: 60,
  });

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 2),
    roomId: place.rooms[0]?.id,
    customerId: customer.id,
    guests: [{ customerId: customer.id }],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: reservation.id });

  return {
    client,
    key,
    token,
    line,
    reservation,
    path: `/portal/v1/me/reservations/${reservation.number}`,
  };
};

describe("a guest's orders, at their limits", () => {
  it("orders the menu's own duration, whatever the app sends", async () => {
    const { client, key, token, line, reservation, path } = await guestInHouse();

    const ordered = await send(`${path}/orders`, {
      key,
      token,
      body: { serviceId: line.id, idempotencyKey: 'four-hours', durationMinutes: 240 },
    });

    expect(ordered).toMatchObject({ status: 200, body: { durationMinutes: 60 } });
    await expect(
      client.serviceOrder.list({
        propertyId: reservation.propertyId,
        reservationId: reservation.id,
      }),
    ).resolves.toMatchObject({ items: [{ durationMinutes: 60 }] });
  });

  it('answers 429 past twenty orders a minute from one guest', async () => {
    const { key, token, line, path } = await guestInHouse();

    const order = (count: number) =>
      send(`${path}/orders`, {
        key,
        token,
        body: { serviceId: line.id, idempotencyKey: `order-key-${count}` },
      });

    for (let count = 0; count < 20; count += 1) {
      expect((await order(count)).status).toBe(200);
    }

    expect((await order(20)).status).toBe(429);
  });

  it("serves a guest their own hotel's stay, never another hotel's with the same number", async () => {
    const here = await guestInHouse('Massage');
    const there = await guestInHouse('Sauna');

    expect(there.reservation.number).toBe(here.reservation.number);

    await expect(
      send(`${here.path}/services`, { key: there.key, token: there.token }),
    ).resolves.toMatchObject({
      status: 200,
      body: [{ id: there.line.id, name: 'Sauna' }],
    });
    await expect(
      send(`${here.path}/orders`, {
        key: there.key,
        token: there.token,
        body: { serviceId: here.line.id, idempotencyKey: 'across-hotels' },
      }),
    ).resolves.toMatchObject({ status: 404, body: { data: { record: 'service' } } });
    await expect(
      here.client.serviceOrder.list({
        propertyId: here.reservation.propertyId,
        reservationId: here.reservation.id,
      }),
    ).resolves.toMatchObject({ items: [] });
  });
});
