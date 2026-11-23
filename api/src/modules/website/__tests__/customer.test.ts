import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { addCustomer } from '#/test/fake-core.ts';
import { depositPlan, guest, Hold, holdFor } from '#/test/booking.ts';
import { clientAs, type Client, type Hotel, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';
import { fakeCustomerTokens } from '#/test/session.ts';
import { Body, sender, servedApp, WEBSITE_ORIGINS, websiteKey } from '#/test/website.ts';

const address = servedApp();

let tokenFor: Awaited<ReturnType<typeof fakeCustomerTokens>>;

beforeAll(async () => {
  tokenFor = await fakeCustomerTokens();
});

const send = sender(address);

const Mine = z.array(z.object({ number: z.string(), status: z.string() }));
const Booked = z.object({ number: z.string() });

const signedInHotel = async (depositPercent = 0) => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client, 3);
  const plan = await depositPlan(client, place, depositPercent);
  const key = await websiteKey(client, place.property.id);
  const customer = addCustomer(org, { firstName: 'Saraa', primaryEmail: guest.email });
  const token = await tokenFor(org, customer.id);

  return { org, client, place, plan, key, customer, token };
};

const bookAs = async (
  stay: { key: string; place: Hotel; ratePlanId: string },
  tag: string,
  token?: string,
) => {
  const hold = Hold.parse(
    (await send('/public/v1/holds', { key: stay.key, body: holdFor(stay.place, `hold-${tag}`) }))
      .body,
  );

  return send('/public/v1/reservations', {
    key: stay.key,
    token,
    body: { holdId: hold.id, ratePlanId: stay.ratePlanId, guest, idempotencyKey: `book-${tag}` },
  });
};

const deskBooking = async (client: Client, place: Hotel, customerId: string) =>
  client.reservation.create({ ...stayOf(place, 20, 21), adults: 1, guests: [], customerId });

const preflight = (origin: string) =>
  fetch(`${address()}/customer/reservations`, {
    method: 'OPTIONS',
    headers: {
      origin,
      'access-control-request-method': 'GET',
      'access-control-request-headers': 'authorization',
    },
  });

describe('customer API', () => {
  it("shows a signed-in guest the bookings they made, never another guest's, another hotel's or one typed in with their email", async () => {
    const hotelA = await signedInHotel();
    const stay = { key: hotelA.key, place: hotelA.place, ratePlanId: hotelA.plan.id };
    const { number } = Booked.parse((await bookAs(stay, 'mine', hotelA.token)).body);

    const typedIn = Booked.parse((await bookAs(stay, 'anonymous')).body);

    const stranger = addCustomer(hotelA.org, { firstName: 'Other' });
    const strangerToken = await tokenFor(hotelA.org, stranger.id);
    const hotelB = await signedInHotel();

    const mine = await send('/customer/reservations', { token: hotelA.token });

    expect(mine.status).toBe(200);
    expect(Mine.parse(mine.body).map((row) => row.number)).toEqual([number]);
    expect(
      (await send(`/customer/reservations/${number}`, { token: hotelA.token })).body,
    ).toMatchObject({
      number,
      status: 'confirmed',
      totalAmount: 2 * NIGHT,
    });
    expect(
      Mine.parse((await send('/customer/reservations', { token: strangerToken })).body),
    ).toEqual([]);

    for (const [token, other] of [
      [strangerToken, number],
      [hotelB.token, number],
      [hotelA.token, typedIn.number],
    ] as const) {
      expect((await send(`/customer/reservations/${other}`, { token })).status).toBe(404);
      expect((await send(`/customer/reservations/${other}/pay`, { token, body: {} })).status).toBe(
        404,
      );
      expect(
        (await send(`/customer/reservations/${other}/cancel`, { token, body: {} })).status,
      ).toBe(404);
    }

    expect(
      (await send(`/customer/reservations/${number}`, { token: hotelA.token })).body,
    ).toMatchObject({
      status: 'confirmed',
    });

    const text = JSON.stringify(mine.body);

    for (const internal of [
      'customerId',
      'createdBy',
      'notes',
      'roomId',
      'orgId',
      'rateId',
      '"id"',
    ]) {
      expect(text).not.toContain(internal);
    }

    expect((await send('/customer/me', { token: hotelA.token })).body).toMatchObject({
      id: hotelA.customer.id,
    });
  });

  it('pays the deposit and cancels a booking made online, and leaves desk bookings to the hotel', async () => {
    const signed = await signedInHotel(30);
    const stay = { key: signed.key, place: signed.place, ratePlanId: signed.plan.id };
    const { number } = Booked.parse((await bookAs(stay, 'pay', signed.token)).body);
    const token = signed.token;

    const paying = await send(`/customer/reservations/${number}/pay`, { token, body: {} });

    expect(paying.status).toBe(200);
    expect(paying.body).toMatchObject({ amount: Math.round(2 * NIGHT * 0.3) });

    const cancelled = await send(`/customer/reservations/${number}/cancel`, { token, body: {} });

    expect(cancelled.body).toMatchObject({ number, status: 'cancelled' });

    const desk = await deskBooking(signed.client, signed.place, signed.customer.id);

    expect(
      Mine.parse((await send('/customer/reservations', { token })).body).map((row) => row.number),
    ).toContain(desk.number);

    for (const action of ['pay', 'cancel']) {
      const refused = await send(`/customer/reservations/${desk.number}/${action}`, {
        token,
        body: {},
      });

      expect(refused.status).toBe(409);
      expect(refused.body).toMatchObject({ code: 'NOT_BOOKED_ONLINE' });
    }

    expect((await signed.client.reservation.get({ id: desk.id })).status).toBe(desk.status);
  });

  it('answers 401 without a token, with a forged or expired one, or one for another hotel', async () => {
    const signed = await signedInHotel();
    const forged = `${signed.token.slice(0, -4)}AAAA`;

    const expired = await tokenFor(
      signed.org,
      signed.customer.id,
      Math.floor(Date.now() / 1000) - 300,
    );

    const elsewhere = await tokenFor(newOrg(), signed.customer.id);

    for (const token of [undefined, 'not-a-token', forged, expired]) {
      const answer = await send('/customer/reservations', { token });

      expect(answer.status).toBe(401);
      expect(Body.parse(answer.body)).toMatchObject({ code: 'UNAUTHORIZED' });
    }

    const stay = { key: signed.key, place: signed.place, ratePlanId: signed.plan.id };

    expect((await bookAs(stay, 'other-hotel', elsewhere)).status).toBe(401);
  });

  it('stops guests once the hotel turns the website off, and their changes once booking is off', async () => {
    const signed = await signedInHotel();
    const stay = { key: signed.key, place: signed.place, ratePlanId: signed.plan.id };
    const { number } = Booked.parse((await bookAs(stay, 'turned-off', signed.token)).body);
    const token = signed.token;

    await signed.client.website.update({
      enabled: true,
      access: ['availability'],
      propertyId: signed.place.property.id,
    });

    expect((await send(`/customer/reservations/${number}`, { token })).status).toBe(200);
    expect(
      (await send(`/customer/reservations/${number}/cancel`, { token, body: {} })).status,
    ).toBe(403);

    await signed.client.website.update({
      propertyId: signed.place.property.id,
      enabled: false,
      access: [],
    });

    expect((await send('/customer/reservations', { token })).status).toBe(403);
    expect((await send(`/customer/reservations/${number}/pay`, { token, body: {} })).status).toBe(
      403,
    );
    expect(
      (await signed.client.reservation.list({})).items.find((row) => row.number === number),
    ).toMatchObject({ status: 'confirmed' });
  });

  it("serves the website API to a core customer token with no key while the hotel's website API is on", async () => {
    const signed = await signedInHotel();
    const otherWebsite = await tokenFor(signed.org, signed.customer.id, '15m', 'shop');

    expect(await send('/public/v1/properties', { token: signed.token })).toMatchObject({
      status: 200,
      body: { items: [{ id: signed.place.property.id }] },
    });
    expect((await send('/public/v1/properties')).status).toBe(401);
    expect((await send('/public/v1/properties', { token: otherWebsite })).status).toBe(401);

    await signed.client.website.update({
      propertyId: signed.place.property.id,
      enabled: false,
      access: [],
    });

    expect((await send('/public/v1/properties', { token: signed.token })).status).toBe(401);
    expect((await send('/public/v1/properties', { key: signed.key })).status).toBe(401);
  });

  it("serves a browser only on the website's own web addresses", async () => {
    const { token } = await signedInHotel();

    for (const origin of WEBSITE_ORIGINS) {
      const answer = await fetch(`${address()}/customer/me`, {
        headers: { origin, authorization: `Bearer ${token}` },
      });

      expect(answer.status).toBe(200);
      expect(answer.headers.get('access-control-allow-origin')).toBe(origin);
    }

    for (const origin of [
      'https://evil.example.com',
      'https://book.example.org.evil.com',
      'http://book.example.org',
    ]) {
      expect(await send('/customer/me', { token, origin })).toMatchObject({
        status: 403,
        body: { code: 'ORIGIN_NOT_ALLOWED' },
      });
    }

    // An app or a server sends no origin.
    expect((await send('/customer/me', { token })).status).toBe(200);
    expect((await preflight('https://book.example.org')).status).toBe(204);
  });

  it('follows the web addresses staff change, and keeps the website id', async () => {
    const { client, place, token } = await signedInHotel();
    const propertyId = place.property.id;
    const before = await client.website.get({ propertyId });

    const after = await client.website.updateSignIn({
      propertyId,
      domain: 'Stay.Example.MN',
      name: 'Khan Hotel Ulaanbaatar',
      origins: ['HTTPS://Stay.Example.MN'],
    });

    expect(after).toMatchObject({
      domain: 'stay.example.mn',
      name: 'Khan Hotel Ulaanbaatar',
      origins: ['https://stay.example.mn'],
      websiteId: before.websiteId,
    });
    expect((await send('/customer/me', { token, origin: 'https://stay.example.mn' })).status).toBe(
      200,
    );
    expect((await send('/customer/me', { token, origin: 'https://book.example.org' })).status).toBe(
      403,
    );
    await expect(
      client.website.updateSignIn({
        propertyId,
        domain: '',
        name: 'Khan',
        origins: ['https://stay.example.mn/book'],
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('saves the public site as a host name, or none', async () => {
    const { client, place } = await signedInHotel();
    const propertyId = place.property.id;

    const signIn = (domain: string) =>
      client.website.updateSignIn({
        propertyId,
        domain,
        name: 'Khan',
        origins: ['https://stay.example.mn'],
      });

    expect(await signIn('a.example.mn')).toMatchObject({ domain: 'a.example.mn' });
    expect(await signIn('')).toMatchObject({ domain: '' });

    for (const domain of [
      'https://book.example.mn',
      'book.example.mn/stay',
      'localhost',
      'book example.mn',
    ]) {
      await expect(signIn(domain)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    }

    expect(await client.website.get({ propertyId })).toMatchObject({ domain: '' });
  });

  it('documents the customer routes for core’s API reference', async () => {
    const response = await fetch(`${address()}/api/openapi/customer.json`);
    const doc = z.object({ paths: z.record(z.string(), z.unknown()) }).parse(await response.json());

    expect(Object.keys(doc.paths)).toEqual(
      expect.arrayContaining([
        '/customer/me',
        '/customer/reservations',
        '/customer/reservations/{number}',
        '/customer/reservations/{number}/pay',
        '/customer/reservations/{number}/cancel',
        '/customer/reservations/{number}/services',
        '/customer/reservations/{number}/orders',
        '/customer/reservations/{number}/orders/{id}/cancel',
      ]),
    );
  });
});
