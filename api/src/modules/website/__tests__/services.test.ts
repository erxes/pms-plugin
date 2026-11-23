import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { addCustomer, addProduct } from '#/test/fake-core.ts';
import { clientAs, daysFromNow, hotel, newOrg, stayOf } from '#/test/helpers.ts';
import { fakeCustomerTokens } from '#/test/session.ts';
import { sender, servedApp, websiteKey } from '#/test/website.ts';

const send = sender(servedApp());

let tokenFor: Awaited<ReturnType<typeof fakeCustomerTokens>>;

beforeAll(async () => {
  tokenFor = await fakeCustomerTokens();
});

/** Ten in the morning on the stay's second day, inside the massage's hours. */
const WANTED = `${daysFromNow(1)}T10:00:00.000Z`;

/** ₮80,000 in the currency's smallest unit. */
const MASSAGE = 8_000_000;

/** What a guest's app sends: the service, and a key so sending it twice orders once. */
const asked = (serviceId: string, idempotencyKey = `first-${serviceId}`) => ({
  serviceId,
  idempotencyKey,
});

/** What a guest sees of an order: nothing else, so no internal field leaks. */
const GuestOrder = z.strictObject({
  id: z.string(),
  service: z.string(),
  quantity: z.int(),
  unitPrice: z.int(),
  currency: z.string(),
  taxPercent: z.number(),
  taxIncluded: z.boolean(),
  wantedAt: z.string().nullable(),
  durationMinutes: z.number().nullable(),
  note: z.string(),
  status: z.string(),
  createdAt: z.string(),
});

/** A signed-in guest with a booking made at the desk, at a hotel whose menu has massage. */
const signedInGuest = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client);

  const key = await websiteKey(client, place.property.id);

  const customer = addCustomer(org, { firstName: 'Saraa', primaryEmail: 'saraa@example.com' });
  const token = await tokenFor(org, customer.id);

  const product = await addProduct(org, {
    name: 'Massage',
    kind: 'service',
    price: MASSAGE,
    currency: 'MNT',
  });

  const massage = await client.service.create({
    propertyId: place.property.id,
    productId: product.id,
    description: 'Sixty minutes',
    opensAt: '08:00',
    closesAt: '18:30',
    durationMinutes: 60,
  });

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 2),
    roomId: place.rooms[0]?.id,
    customerId: customer.id,
    guests: [{ customerId: customer.id }],
    confirm: true,
  });

  const path = `/portal/v1/me/reservations/${reservation.number}`;

  return { org, client, place, key, token, product, massage, reservation, path };
};

const inHouse = async () => {
  const setup = await signedInGuest();

  await setup.client.stay.checkIn({ reservationId: setup.reservation.id });

  return setup;
};

describe('guest service orders', () => {
  it('lets a guest in the house order from the menu, see the order and cancel it', async () => {
    const { client, key, token, massage, reservation, path } = await inHouse();

    const menu = await send(`${path}/services`, { key, token });

    expect(menu).toEqual({
      status: 200,
      body: [
        {
          id: massage.id,
          name: 'Massage',
          description: 'Sixty minutes',
          opensAt: '08:00',
          timezone: 'UTC',
          closesAt: '18:30',
          durationMinutes: 60,
          price: MASSAGE,
          currency: 'MNT',
          taxPercent: 0,
          taxIncluded: true,
        },
      ],
    });

    const ordered = await send(`${path}/orders`, {
      key,
      token,
      body: {
        ...asked(massage.id),
        quantity: 2,
        wantedAt: WANTED,
        note: 'After the pool',
      },
    });

    expect(ordered.status).toBe(200);

    const order = GuestOrder.parse(ordered.body);

    expect(order).toMatchObject({
      service: 'Massage',
      quantity: 2,
      unitPrice: MASSAGE,
      currency: 'MNT',
      wantedAt: WANTED,
      note: 'After the pool',
      status: 'requested',
      durationMinutes: 60,
    });
    await expect(
      client.serviceOrder.list({ reservationId: reservation.id }),
    ).resolves.toMatchObject({ items: [{ id: order.id, channel: 'guest', createdBy: 'website' }] });
    await expect(send(`${path}/orders`, { key, token })).resolves.toEqual({
      status: 200,
      body: [order],
    });

    const cancelled = await send(`${path}/orders/${order.id}/cancel`, { key, token, body: {} });

    expect(cancelled).toEqual({ status: 200, body: { ...order, status: 'cancelled' } });
    await expect(
      send(`${path}/orders/${order.id}/cancel`, { key, token, body: {} }),
    ).resolves.toMatchObject({ status: 409, body: { code: 'WRONG_STATUS' } });
  });

  it('shows the menu before check-in, but takes orders only in the house', async () => {
    const { key, token, massage, path } = await signedInGuest();

    expect((await send(`${path}/services`, { key, token })).status).toBe(200);
    await expect(
      send(`${path}/orders`, { key, token, body: asked(massage.id) }),
    ).resolves.toMatchObject({ status: 409, body: { code: 'NOT_IN_HOUSE' } });
  });

  it("keeps out other guests, other hotels' guests and other stays' orders", async () => {
    const { org, client, place, key, token, massage, path } = await inHouse();
    const stranger = addCustomer(org, { firstName: 'Other' });
    const strangerToken = await tokenFor(org, stranger.id);
    const elsewhere = newOrg();
    const elsewhereGuest = addCustomer(elsewhere, { firstName: 'Far' });

    const otherClient = clientAs(elsewhere);
    const elsewherePlace = await hotel(otherClient);

    const elsewhereKey = await websiteKey(otherClient, elsewherePlace.property.id);
    const elsewhereToken = await tokenFor(elsewhere, elsewhereGuest.id);

    // Each guest calls with their own hotel's portal token.
    for (const [otherKey, other] of [
      [key, strangerToken],
      [elsewhereKey, elsewhereToken],
    ]) {
      for (const [route, body] of [
        ['/services', undefined],
        ['/orders', undefined],
        ['/orders', asked(massage.id)],
      ] as const) {
        await expect(
          send(`${path}${route}`, { key: otherKey, token: other, body }),
        ).resolves.toMatchObject({
          status: 404,
        });
      }
    }

    const theirs = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: place.rooms[1]?.id,
      customerId: stranger.id,
      guests: [{ customerId: stranger.id }],
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: theirs.id });

    const theirOrder = await client.serviceOrder.create({
      reservationId: theirs.id,
      serviceId: massage.id,
    });

    await expect(
      send(`${path}/orders/${theirOrder.id}/cancel`, { key, token, body: {} }),
    ).resolves.toMatchObject({ status: 404, body: { data: { record: 'service_order' } } });
    await expect(client.serviceOrder.get({ id: theirOrder.id })).resolves.toMatchObject({
      status: 'requested',
    });

    await client.service.update({ id: massage.id, active: false });

    await expect(
      send(`${path}/orders`, { key, token, body: asked(massage.id) }),
    ).resolves.toMatchObject({ status: 404, body: { data: { record: 'service' } } });
    await expect(send(`${path}/services`, { key, token })).resolves.toEqual({
      status: 200,
      body: [],
    });
  });

  it('leaves an order staff accepted to the hotel', async () => {
    const { client, key, token, massage, path } = await inHouse();
    const ordered = await send(`${path}/orders`, { key, token, body: asked(massage.id) });
    const { id } = GuestOrder.parse(ordered.body);

    await client.serviceOrder.accept({ id });

    await expect(
      send(`${path}/orders/${id}/cancel`, { key, token, body: {} }),
    ).resolves.toMatchObject({
      status: 409,
      body: { code: 'WRONG_STATUS', data: { status: 'accepted' } },
    });
  });

  it('stops ordering once the hotel turns its website off', async () => {
    const { client, place, key, token, massage, path } = await inHouse();

    await client.website.update({ propertyId: place.property.id, enabled: false, access: [] });

    // The portal token no longer names a website with its API on.
    expect((await send(`${path}/services`, { key, token })).status).toBe(401);
    expect((await send(`${path}/orders`, { key, token, body: asked(massage.id) })).status).toBe(
      401,
    );
  });

  it('tells the guest when tax comes on top of the price', async () => {
    const { client, place, key, token, massage, path } = await inHouse();

    await client.property.update({ id: place.property.id, taxPercent: 10, taxIncluded: false });

    const tax = { taxPercent: 10, taxIncluded: false };

    await expect(send(`${path}/services`, { key, token })).resolves.toMatchObject({ body: [tax] });
    await expect(
      send(`${path}/orders`, { key, token, body: asked(massage.id) }),
    ).resolves.toMatchObject({ status: 200, body: tax });
    await expect(send(`${path}/orders`, { key, token })).resolves.toMatchObject({ body: [tax] });
  });

  it('orders once when the app sends an order twice', async () => {
    const { org, client, place, key, token, massage, reservation, path } = await inHouse();
    const first = await send(`${path}/orders`, { key, token, body: asked(massage.id) });
    const again = await send(`${path}/orders`, { key, token, body: asked(massage.id) });

    expect(first.status).toBe(200);
    expect(again).toEqual(first);
    await expect(
      client.serviceOrder.list({ reservationId: reservation.id }),
    ).resolves.toMatchObject({ items: [{ id: GuestOrder.parse(first.body).id }] });

    const pool = await client.service.create({
      propertyId: place.property.id,
      productId: (await addProduct(org, { name: 'Pool', kind: 'service', price: 100 })).id,
    });

    await expect(
      send(`${path}/orders`, {
        key,
        token,
        body: asked(pool.id, asked(massage.id).idempotencyKey),
      }),
    ).resolves.toMatchObject({
      status: 409,
      body: { code: 'TAKEN', data: { field: 'idempotencyKey' } },
    });
    await expect(
      send(`${path}/orders`, { key, token, body: { serviceId: massage.id } }),
    ).resolves.toMatchObject({ status: 400 });
  });

  it('stops a stay at twenty open orders, and takes more once some are settled', async () => {
    const { client, key, token, massage, reservation, path } = await inHouse();
    const open = [];

    for (let count = 0; count < 20; count += 1) {
      open.push(
        await client.serviceOrder.create({ reservationId: reservation.id, serviceId: massage.id }),
      );
    }

    await expect(
      send(`${path}/orders`, { key, token, body: asked(massage.id) }),
    ).resolves.toMatchObject({ status: 409, body: { code: 'TOO_MANY_ORDERS', data: { max: 20 } } });
    await expect(
      client.serviceOrder.create({ reservationId: reservation.id, serviceId: massage.id }),
    ).rejects.toMatchObject({ code: 'TOO_MANY_ORDERS' });

    await client.serviceOrder.complete({ id: open[0]?.id ?? '' });

    expect((await send(`${path}/orders`, { key, token, body: asked(massage.id) })).status).toBe(
      200,
    );
  });

  it("hides a guest's services and orders from another property's website", async () => {
    const { org, client, reservation, key, token, massage, path } = await inHouse();
    const other = await hotel(client);
    const otherKey = await websiteKey(client, other.property.id);

    const { portalId } = await client.website.get({ propertyId: other.property.id });
    const { customerId } = reservation;

    if (!customerId || !portalId) throw new Error('The guest and second site must exist');

    const otherToken = await tokenFor(org, customerId, '15m', portalId);

    for (const body of [undefined, asked(massage.id)]) {
      await expect(
        send(`${path}/orders`, { key: otherKey, token: otherToken, body }),
      ).resolves.toMatchObject({
        status: 404,
      });
    }

    await expect(
      send(`${path}/services`, { key: otherKey, token: otherToken }),
    ).resolves.toMatchObject({
      status: 404,
    });
    await expect(send(`${path}/services`, { key, token })).resolves.toMatchObject({ status: 200 });
  });
});
