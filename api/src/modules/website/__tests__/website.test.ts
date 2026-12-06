import { describe, expect, it } from 'vite-plus/test';
import { CUSTOMER_TOKEN_SCHEME, PORTAL_TOKEN_SCHEME } from '@erxes/core-contract';
import { z } from 'zod';
import { inOrder } from '#/lib/sequence.ts';
import { holdFor } from '#/test/booking.ts';
import { clientAs, daysFromNow, type Hotel, hotel, newOrg, NIGHT } from '#/test/helpers.ts';
import {
  ALL_GROUPS,
  Body,
  servedApp,
  websiteCaller,
  websiteKey as website,
} from '#/test/website.ts';

const address = servedApp();
const call = websiteCaller(address);
const Items = z.object({ items: z.array(Body) });

const stayQuery = (place: Hotel, adults = 2) =>
  `/availability?propertyId=${place.property.id}&checkIn=${daysFromNow(10)}&checkOut=${daysFromNow(12)}&adults=${adults}`;

describe('website API on a portal', () => {
  it("limits each website's portal to its property", async () => {
    const client = clientAs(newOrg());
    const first = await hotel(client);
    const second = await hotel(client);
    const firstId = first.property.id;
    const secondId = second.property.id;
    const firstKey = await website(client, firstId);
    const secondKey = await website(client, secondId);

    expect(
      Items.parse((await call('/properties', firstKey)).body).items.map((item) => item.id),
    ).toEqual([firstId]);
    expect(
      Items.parse((await call('/properties', secondKey)).body).items.map((item) => item.id),
    ).toEqual([secondId]);
    expect((await call(`/properties/${secondId}`, firstKey)).status).toBe(404);

    await client.website.update({ propertyId: firstId, enabled: false, access: [] });

    expect((await call('/properties', firstKey)).status).toBe(401);
    expect((await call('/properties', secondKey)).status).toBe(200);
  });

  it('shows staff the portal and what its server may do, and no key', async () => {
    const client = clientAs(newOrg());
    const { property } = await hotel(client);

    await website(client, property.id);

    const access = await client.website.get({ propertyId: property.id });

    expect(Object.keys(access).toSorted()).toEqual([
      'access',
      'address',
      'domain',
      'enabled',
      'portalId',
    ]);
  });

  it("sees only its own organisation's properties", async () => {
    const mine = clientAs(newOrg());
    const theirs = clientAs(newOrg());
    const ours = await hotel(mine);
    const other = await hotel(theirs);
    const key = await website(mine, ours.property.id);

    await website(theirs, other.property.id);

    const listed = Items.parse((await call('/properties', key)).body);

    expect(listed.items.map((item) => item.id)).toEqual([ours.property.id]);
    // Another organisation's property answers as if it did not exist.
    expect(await call(`/properties/${other.property.id}`, key)).toMatchObject({
      status: 404,
      body: { code: 'NOT_FOUND', message: 'No such property', data: { record: 'property' } },
    });
    expect((await call(stayQuery(other), key)).status).toBe(404);
  });

  it('hides a property when it is archived', async () => {
    const client = clientAs(newOrg());
    const shown = await hotel(client);
    const hidden = await hotel(client);
    const archived = await hotel(client);

    const archiveKey = await website(client, archived.property.id);
    await client.property.setArchived({ id: archived.property.id, archived: true });

    const key = await website(client, shown.property.id);
    const listed = Items.parse((await call('/properties', key)).body);

    expect(listed.items.map((item) => item.id)).toEqual([shown.property.id]);
    expect((await call(`/properties/${hidden.property.id}`, key)).status).toBe(404);
    expect((await call(stayQuery(hidden), key)).status).toBe(404);
    expect((await call(`/properties/${archived.property.id}`, archiveKey)).status).toBe(404);
  });

  it('refuses settings for a property of another organisation', async () => {
    const client = clientAs(newOrg());
    const other = await hotel(clientAs(newOrg()));

    await expect(
      client.website.update({
        enabled: true,
        access: [...ALL_GROUPS],
        propertyId: other.property.id,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'property' } });
  });

  it('answers 403 for a group staff turned off', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const key = await website(client, place.property.id, { access: ['catalog'] });

    expect((await call(`/properties/${place.property.id}`, key)).status).toBe(200);

    const refused = await call(stayQuery(place), key);

    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe('API_OFF');
  });
});

describe('website catalog', () => {
  it('gives a property with its room types and rate plans, and nothing internal', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);

    const propertyId = place.property.id;

    await client.property.update({ id: propertyId, policies: 'No pets' });
    const roomId = place.rooms[0]?.id ?? '';
    await client.note.add({ subject: { type: 'room', id: roomId }, propertyId, body: 'Leaky tap' });
    await client.settings.update({
      propertyId,
      cancellationPolicy: [{ withinDays: 2, penaltyPercent: 50 }],
    });
    await client.roomType.create({ propertyId, code: 'OLD', name: 'Old wing', status: 'inactive' });

    const key = await website(client, propertyId);
    const { status, body } = await call(`/properties/${propertyId}`, key);

    expect(status).toBe(200);
    expect(body).toMatchObject({
      id: propertyId,
      policies: 'No pets',
      checkInTime: '14:00',
      roomTypes: [{ id: place.roomType.id, name: 'Standard' }],
      ratePlans: [
        { id: place.plan.id, cancellationPolicy: [{ withinDays: 2, penaltyPercent: 50 }] },
      ],
    });

    const text = JSON.stringify(body);

    for (const internal of [
      'orgId',
      'createdBy',
      'productId',
      'Leaky tap',
      'reservationPrefix',
      '"101"',
    ]) {
      expect(text).not.toContain(internal);
    }
  });

  it('prices free rooms for the dates and guests, and offers none once sold out', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const key = await website(client, place.property.id);

    const open = await call(stayQuery(place), key);

    expect(open.status).toBe(200);
    expect(open.body).toMatchObject({
      currency: 'MNT',
      items: [
        {
          roomTypeId: place.roomType.id,
          available: 1,
          offers: [
            {
              ratePlanId: place.plan.id,
              price: {
                nights: [
                  { date: daysFromNow(10), price: NIGHT },
                  { date: daysFromNow(11), price: NIGHT },
                ],
                total: 2 * NIGHT,
              },
            },
          ],
        },
      ],
    });
    expect(JSON.stringify(open.body)).not.toMatch(/rateId|"sold"|"held"|"blocked"/);

    await client.reservation.create({
      propertyId: place.property.id,
      roomTypeId: place.roomType.id,
      ratePlanId: place.plan.id,
      checkIn: daysFromNow(11),
      checkOut: daysFromNow(12),
      confirm: true,
    });

    expect((await call(stayQuery(place), key)).body).toMatchObject({
      items: [{ available: 0, offers: [] }],
    });
  });

  it('answers 404 for a room type that does not exist, as a hold for it does', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const other = await hotel(client);
    const key = await website(client, place.property.id);

    const missing = {
      status: 404,
      body: { code: 'NOT_FOUND', message: 'No such room type', data: { record: 'room_type' } },
    };

    expect(await call(`${stayQuery(place)}&roomTypeId=no-such-type`, key)).toMatchObject(missing);
    expect(
      await call('/holds', key, { ...holdFor(place, 'no-such-type'), roomTypeId: 'no-such-type' }),
    ).toMatchObject(missing);
    expect(await call(`${stayQuery(place)}&roomTypeId=${other.roomType.id}`, key)).toMatchObject({
      status: 400,
      body: { code: 'WRONG_PROPERTY', data: { field: 'roomTypeId' } },
    });
  });

  it('refuses dates in the past or the wrong way round', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const key = await website(client, place.property.id);

    const at = (checkIn: number, checkOut: number) =>
      `/availability?propertyId=${place.property.id}&checkIn=${daysFromNow(checkIn)}&checkOut=${daysFromNow(checkOut)}`;

    expect((await call(at(-3, -1), key)).status).toBe(400);
    expect((await call(at(5, 4), key)).status).toBe(400);
  });
});

describe('website limits', () => {
  it('answers 429 past 1200 calls a minute from one website server, and not for another', async () => {
    const busyClient = clientAs(newOrg());
    const quietClient = clientAs(newOrg());
    const busyProperty = await hotel(busyClient);
    const quietProperty = await hotel(quietClient);
    const busy = await website(busyClient, busyProperty.property.id);
    const quiet = await website(quietClient, quietProperty.property.id);

    await inOrder(Array.from({ length: 12 }), () =>
      Promise.all(
        Array.from({ length: 100 }, () =>
          fetch(`${address()}/portal/v1/properties`, {
            headers: { 'x-portal-token': busy },
          }).then((response) => response.arrayBuffer()),
        ),
      ),
    );

    const refused = await call('/properties', busy);

    expect(refused.status).toBe(429);
    expect(refused.body.code).toBe('RATE_LIMITED');
    expect((await call('/properties', quiet)).status).toBe(200);
  }, 30_000);
});

describe('website document', () => {
  it('documents the website routes, readable from any origin', async () => {
    const response = await fetch(`${address()}/api/openapi/portal.json`, {
      headers: { origin: 'https://acme.example.com' },
    });

    const doc = z.object({ paths: z.record(z.string(), z.unknown()) }).parse(await response.json());

    expect(response.headers.get('access-control-allow-origin')).toBe('https://acme.example.com');
    expect(Object.keys(doc.paths)).toEqual(
      expect.arrayContaining([
        '/portal/v1/properties',
        '/portal/v1/properties/{id}',
        '/portal/v1/availability',
        '/portal/v1/tables/{tableId}/orders/recover',
        '/portal/v1/me',
        '/portal/v1/me/reservations',
        '/portal/v1/me/reservations/{number}',
        '/portal/v1/me/reservations/{number}/pay',
        '/portal/v1/me/reservations/{number}/cancel',
        '/portal/v1/me/reservations/{number}/services',
        '/portal/v1/me/reservations/{number}/orders',
        '/portal/v1/me/reservations/{number}/orders/{id}/cancel',
      ]),
    );
  });

  it("documents the guest's /me routes as needing the portal's and the guest's tokens, and no customer document", async () => {
    const doc = z
      .object({
        paths: z.record(
          z.string(),
          z.record(z.string(), z.object({ security: z.unknown().optional() })),
        ),
      })
      .parse(await (await fetch(`${address()}/api/openapi/portal.json`)).json());

    expect(doc.paths['/portal/v1/me/reservations']?.get?.security).toEqual([
      { [PORTAL_TOKEN_SCHEME]: [], [CUSTOMER_TOKEN_SCHEME]: [] },
    ]);
    expect((await fetch(`${address()}/api/openapi/customer.json`)).status).toBe(404);
  });

  it("documents the language each read of the hotel's text takes", async () => {
    const doc = z
      .object({
        paths: z.record(
          z.string(),
          z.record(
            z.string(),
            z.object({
              parameters: z.array(z.object({ name: z.string(), in: z.string() })).optional(),
            }),
          ),
        ),
      })
      .parse(await (await fetch(`${address()}/api/openapi/portal.json`)).json());

    const reads = [
      '/portal/v1/properties',
      '/portal/v1/properties/{id}',
      '/portal/v1/availability',
      '/portal/v1/tables/{tableId}',
      '/portal/v1/me/reservations/{number}/services',
      '/portal/v1/me/reservations/{number}/orders',
      '/portal/v1/orders/{id}',
    ];

    const withoutLanguage = reads.filter(
      (path) =>
        !doc.paths[path]?.get?.parameters?.some(
          (parameter) => parameter.name === 'lang' && parameter.in === 'query',
        ),
    );

    expect(withoutLanguage).toEqual([]);
  });
});
