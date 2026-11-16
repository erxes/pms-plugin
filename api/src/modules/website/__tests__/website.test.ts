import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { createApp } from '#/server.ts';
import { inOrder } from '#/lib/sequence.ts';
import {
  type Client,
  clientAs,
  daysFromNow,
  type Hotel,
  hotel,
  newOrg,
  NIGHT,
} from '#/test/helpers.ts';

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

const Body = z.record(z.string(), z.unknown());

const call = async (path: string, key?: string) => {
  const response = await fetch(`${base}/public/v1${path}`, {
    headers: key ? { 'x-api-key': key } : {},
  });

  return { status: response.status, body: Body.parse(await response.json()) };
};

const Items = z.object({ items: z.array(Body) });

const ALL_GROUPS = ['catalog', 'availability'] as const;

const website = async (
  client: Client,
  options: { access?: ('catalog' | 'availability')[]; propertyIds?: string[] } = {},
) => {
  const { key } = await client.website.replaceKey();

  await client.website.update({
    enabled: true,
    access: options.access ?? [...ALL_GROUPS],
    propertyIds: options.propertyIds ?? [],
  });

  return key;
};

const stayQuery = (place: Hotel, adults = 2) =>
  `/availability?propertyId=${place.property.id}&checkIn=${daysFromNow(10)}&checkOut=${daysFromNow(12)}&adults=${adults}`;

describe('website API key', () => {
  it('refuses calls without a key, with a wrong one, an old one or while turned off', async () => {
    const client = clientAs(newOrg());
    const old = await website(client);
    const key = await website(client);

    expect((await call('/properties')).status).toBe(401);
    expect(
      (await call('/properties', `${key.slice(0, -1)}${key.endsWith('0') ? '1' : '0'}`)).status,
    ).toBe(401);
    expect((await call('/properties', old)).status).toBe(401);
    expect((await call('/properties', key)).status).toBe(200);

    await client.website.update({ enabled: false, access: [...ALL_GROUPS], propertyIds: [] });

    expect((await call('/properties', key)).status).toBe(401);
  });

  it('shows staff only a preview of the key, never the key or its hash', async () => {
    const client = clientAs(newOrg());
    const key = await website(client);
    const access = await client.website.get();

    expect(JSON.stringify(access)).not.toContain(key.slice(-60));
    expect(access.keyPreview).toBe(`sk_…${key.slice(-4)}`);
    expect(Object.keys(access).toSorted()).toEqual([
      'access',
      'address',
      'enabled',
      'keyPreview',
      'propertyIds',
    ]);
  });

  it("sees only its own organisation's properties", async () => {
    const mine = clientAs(newOrg());
    const theirs = clientAs(newOrg());
    const ours = await hotel(mine);
    const other = await hotel(theirs);
    const key = await website(mine);
    const theirKey = await website(theirs);

    const listed = Items.parse((await call('/properties', key)).body);

    expect(listed.items.map((item) => item.id)).toEqual([ours.property.id]);
    expect((await call(`/properties/${other.property.id}`, key)).status).toBe(404);
    expect((await call(stayQuery(other), key)).status).toBe(404);

    const secretOfTheirs = theirKey.slice(theirKey.lastIndexOf('_'));
    const mineWithTheirSecret = `${key.slice(0, key.lastIndexOf('_'))}${secretOfTheirs}`;

    expect((await call('/properties', mineWithTheirSecret)).status).toBe(401);
  });

  it('sees only the properties staff chose, and none archived', async () => {
    const client = clientAs(newOrg());
    const shown = await hotel(client);
    const hidden = await hotel(client);
    const archived = await hotel(client);

    await client.property.setArchived({ id: archived.property.id, archived: true });

    const key = await website(client, { propertyIds: [shown.property.id, archived.property.id] });
    const listed = Items.parse((await call('/properties', key)).body);

    expect(listed.items.map((item) => item.id)).toEqual([shown.property.id]);
    expect((await call(`/properties/${hidden.property.id}`, key)).status).toBe(404);
    expect((await call(stayQuery(hidden), key)).status).toBe(404);
    expect((await call(`/properties/${archived.property.id}`, key)).status).toBe(404);
  });

  it('refuses a property of another organisation in the allow list', async () => {
    const client = clientAs(newOrg());
    const other = await hotel(clientAs(newOrg()));

    await client.website.replaceKey();

    await expect(
      client.website.update({
        enabled: true,
        access: [...ALL_GROUPS],
        propertyIds: [other.property.id],
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('answers 403 for a group staff turned off', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const key = await website(client, { access: ['catalog'] });

    expect((await call(`/properties/${place.property.id}`, key)).status).toBe(200);

    const refused = await call(stayQuery(place), key);

    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe('FORBIDDEN');
  });
});

describe('website catalog', () => {
  it('gives a property with its room types and rate plans, and nothing internal', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);

    await client.property.update({ id: place.property.id, policies: 'No pets' });
    await client.room.update({ id: place.rooms[0]?.id ?? '', notes: 'Leaky tap' });
    await client.settings.update({ cancellationPolicy: [{ withinDays: 2, penaltyPercent: 50 }] });
    await client.roomType.create({
      propertyId: place.property.id,
      code: 'OLD',
      name: 'Old wing',
      status: 'inactive',
    });

    const key = await website(client);
    const { status, body } = await call(`/properties/${place.property.id}`, key);

    expect(status).toBe(200);
    expect(body).toMatchObject({
      id: place.property.id,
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
    const key = await website(client);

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

  it('refuses dates in the past or the wrong way round', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const key = await website(client);

    const at = (checkIn: number, checkOut: number) =>
      `/availability?propertyId=${place.property.id}&checkIn=${daysFromNow(checkIn)}&checkOut=${daysFromNow(checkOut)}`;

    expect((await call(at(-3, -1), key)).status).toBe(400);
    expect((await call(at(5, 4), key)).status).toBe(400);
  });
});

describe('website limits', () => {
  it('answers 429 past 1200 calls a minute for one organisation, and not for another', async () => {
    const busy = await website(clientAs(newOrg()));
    const quiet = await website(clientAs(newOrg()));

    await inOrder(Array.from({ length: 12 }), () =>
      Promise.all(
        Array.from({ length: 100 }, () =>
          fetch(`${base}/public/v1/properties`, {
            headers: { 'x-api-key': busy },
          }).then((response) => response.arrayBuffer()),
        ),
      ),
    );

    const refused = await call('/properties', busy);

    expect(refused.status).toBe(429);
    expect(refused.body.code).toBe('RATE_LIMITED');
    expect((await call('/properties', quiet)).status).toBe(200);
  });
});

describe('website document', () => {
  it('documents the website routes, readable from any origin', async () => {
    const response = await fetch(`${base}/api/openapi/website.json`, {
      headers: { origin: 'https://acme.example.com' },
    });

    const doc = z.object({ paths: z.record(z.string(), z.unknown()) }).parse(await response.json());

    expect(response.headers.get('access-control-allow-origin')).toBe('https://acme.example.com');
    expect(Object.keys(doc.paths)).toEqual(
      expect.arrayContaining([
        '/public/v1/properties',
        '/public/v1/properties/{id}',
        '/public/v1/availability',
      ]),
    );
  });
});
