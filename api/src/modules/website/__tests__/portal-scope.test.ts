import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { depositPlan, guest, Hold, holdFor } from '#/test/booking.ts';
import { estate } from '#/test/estate.ts';
import { addCustomer } from '#/test/fake-core.ts';
import { type Client, daysFromNow, type Hotel, stayOf } from '#/test/helpers.ts';
import { fakeCustomerTokens } from '#/test/session.ts';
import { sender, servedApp, websiteCaller, websiteKey } from '#/test/website.ts';

const address = servedApp();
const call = websiteCaller(address);
const send = sender(address);

let tokenFor: Awaited<ReturnType<typeof fakeCustomerTokens>>;

beforeAll(async () => {
  tokenFor = await fakeCustomerTokens();
});

const notFound = { status: 404, body: { code: 'NOT_FOUND' } };

/**
 * Every portal operation by the family whose test below proves the portal of A reaches nothing
 * of B. A new operation fails the walk until it is placed in a family and that family's test
 * covers how it finds its property.
 */
const FAMILIES: Record<string, string> = {
  'get /properties': 'catalog',
  'get /properties/{id}': 'catalog',
  'get /availability': 'catalog',
  'post /holds': 'booking',
  'get /holds/{id}': 'booking',
  'post /holds/{id}/release': 'booking',
  'post /reservations': 'booking',
  'post /reservations/lookup': 'booking',
  'post /reservations/cancel': 'booking',
  'post /reservations/pay': 'booking',
  'get /tables/{tableId}': 'restaurant',
  'post /tables/{tableId}/quote': 'restaurant',
  'post /tables/{tableId}/orders': 'restaurant',
  'post /tables/{tableId}/orders/recover': 'restaurant',
  'get /orders/{id}': 'restaurant',
  'post /orders/{id}/pay': 'restaurant',
  'get /me': 'guest',
  'get /me/reservations': 'guest',
  'get /me/reservations/{number}': 'guest',
  'post /me/reservations/{number}/pay': 'guest',
  'post /me/reservations/{number}/cancel': 'guest',
  'get /me/reservations/{number}/services': 'guest',
  'get /me/reservations/{number}/orders': 'guest',
  'post /me/reservations/{number}/orders': 'guest',
  'post /me/reservations/{number}/orders/{id}/cancel': 'guest',
};

const PortalDoc = z.object({ paths: z.record(z.string(), z.record(z.string(), z.unknown())) });

/** A website booking at the place, made through its portal, and the code it answers with. */
const bookOnline = async (key: string, place: Hotel, planId: string) => {
  const hold = Hold.parse((await call('/holds', key, holdFor(place, `hold-${planId}`))).body);

  const booked = await call('/reservations', key, {
    holdId: hold.id,
    ratePlanId: planId,
    guest,
    idempotencyKey: `book-${planId}`,
  });

  return z.object({ code: z.string(), number: z.string() }).parse(booked.body);
};

const portalOf = async (client: Client, propertyId: string) =>
  (await client.website.get({ propertyId })).portalId ?? '';

describe("a property's portal", () => {
  it('the portal of A cannot read or book a B room type', async () => {
    const { owner, a, b } = await estate();
    const key = await websiteKey(owner, a.property.id);

    await depositPlan(owner, a, 30);
    await depositPlan(owner, b, 30);

    const stay = `checkIn=${daysFromNow(10)}&checkOut=${daysFromNow(12)}&adults=1`;

    const inA = await call(
      `/availability?propertyId=${a.property.id}&roomTypeId=${b.roomType.id}&${stay}`,
      key,
    );

    expect(inA).toMatchObject({ status: 404, body: { code: 'NOT_FOUND' } });
    expect(await call(`/properties/${b.property.id}`, key)).toMatchObject({
      status: 404,
      body: { code: 'NOT_FOUND' },
    });
    expect(await call(`/availability?propertyId=${b.property.id}&${stay}`, key)).toMatchObject({
      status: 404,
      body: { code: 'NOT_FOUND' },
    });

    const crossed = { ...holdFor(a, 'cross-hold-1'), roomTypeId: b.roomType.id };

    expect(await call('/holds', key, crossed)).toMatchObject({
      status: 404,
      body: { code: 'NOT_FOUND' },
    });
    expect(await call('/holds', key, holdFor(b, 'cross-hold-2'))).toMatchObject({
      status: 404,
      body: { code: 'NOT_FOUND' },
    });
  });

  it('names every portal operation in a family the tests below cover', async () => {
    const doc = PortalDoc.parse(await (await fetch(`${address()}/api/openapi/portal.json`)).json());

    const operations = Object.entries(doc.paths).flatMap(([path, methods]) =>
      Object.keys(methods).map((method) => `${method} ${path.replace(/^\/portal\/v1/, '')}`),
    );

    expect(operations.filter((operation) => !FAMILIES[operation])).toEqual([]);
  });

  it('the portal of A cannot look up, cancel or pay a booking made at B', async () => {
    const { owner, a, b } = await estate();
    const keyA = await websiteKey(owner, a.property.id);
    const keyB = await websiteKey(owner, b.property.id);
    const plan = await depositPlan(owner, b, 30);
    const { code } = await bookOnline(keyB, b, plan.id);
    const lookup = { code, email: guest.email };

    expect(await call('/reservations/lookup', keyB, lookup)).toMatchObject({ status: 200 });
    expect(await call('/reservations/lookup', keyA, lookup)).toMatchObject(notFound);
    expect(await call('/reservations/cancel', keyA, lookup)).toMatchObject(notFound);
    expect(await call('/reservations/pay', keyA, lookup)).toMatchObject(notFound);
  });

  it("the portal of A cannot open B's table, and the old address answers the same", async () => {
    const { owner, a, b } = await estate();
    const keyA = await websiteKey(owner, a.property.id);
    const keyB = await websiteKey(owner, b.property.id);
    const outlet = await owner.outlet.create({ propertyId: b.property.id, name: 'Grill' });
    const [table] = await owner.outlet.addTables({ outletId: outlet.id, names: ['1'] });
    const atB = `/tables/${table?.id ?? ''}`;

    expect(await call(atB, keyB)).toMatchObject({ status: 200 });
    expect(await call(atB, keyA)).toMatchObject(notFound);
    expect(await send(`/public/v1/properties/${b.property.id}`, { key: keyB })).toMatchObject({
      status: 200,
    });
    expect(await send(`/public/v1/properties/${b.property.id}`, { key: keyA })).toMatchObject(
      notFound,
    );
  });

  it("a guest signed in to A's portal sees none of their bookings at B", async () => {
    const { org, owner, a, b } = await estate();
    const keyA = await websiteKey(owner, a.property.id);
    const keyB = await websiteKey(owner, b.property.id);
    const customer = addCustomer(org, { firstName: 'Saraa', primaryEmail: guest.email });
    const token = await tokenFor(org, customer.id, '15m', await portalOf(owner, a.property.id));
    const tokenB = await tokenFor(org, customer.id, '15m', await portalOf(owner, b.property.id));

    const atB = await owner.reservation.create({
      ...stayOf(b, 20, 21),
      adults: 1,
      guests: [],
      customerId: customer.id,
    });

    const mine = `/me/reservations/${atB.number}`;

    expect(await send(`/portal/v1${mine}`, { key: keyB, token: tokenB })).toMatchObject({
      status: 200,
    });
    expect(await send('/portal/v1/me/reservations', { key: keyA, token })).toMatchObject({
      status: 200,
      body: [],
    });
    expect(await send(`/portal/v1${mine}`, { key: keyA, token })).toMatchObject(notFound);
    expect(await send(`/customer${mine}`, { token: tokenB })).toMatchObject({ status: 200 });
    expect(await send(`/customer${mine}`, { token })).toMatchObject(notFound);
  });
});
