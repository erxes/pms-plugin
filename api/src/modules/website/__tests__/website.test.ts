import { describe, expect, it } from 'vite-plus/test';
import { CUSTOMER_TOKEN_SCHEME, PORTAL_TOKEN_SCHEME } from '@erxes/core-contract';
import { z } from 'zod';
import { inOrder } from '#/lib/sequence.ts';
import { addPortal, corePortal } from '#/test/fake-portals.ts';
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
      'name',
      'origins',
      'portalId',
      'portalShared',
    ]);
  });

  it('saves a website made before sign-in as a portal in core once staff open its settings', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { property } = await hotel(client);

    expect((await client.website.get({ propertyId: property.id })).portalId).toBeNull();

    await client.website.update({ propertyId: property.id, enabled: true, access: ['catalog'] });

    const { portalId } = await client.website.get({ propertyId: property.id });

    expect(corePortal(org)).toMatchObject({ id: portalId, name: property.name, origins: [] });
    expect((await client.website.get({ propertyId: property.id })).portalId).toBe(portalId);
  });

  it('lets a website share a portal made in Settings › Portals, and leave it again', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { property } = await hotel(client);
    const shared = addPortal(org, 'Temptation', ['https://book.example.mn']);

    await expect(
      client.website.attach({ propertyId: property.id, portalId: shared.id }),
    ).resolves.toMatchObject({
      portalId: shared.id,
      portalShared: true,
      origins: ['https://book.example.mn'],
    });
    await expect(
      client.website.attach({ propertyId: property.id, portalId: 'no-such-portal' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    // Its web addresses are the portal's now: saving sign-in keeps them.
    const saved = await client.website.updateSignIn({
      propertyId: property.id,
      name: 'The hotel',
      domain: '',
      origins: ['https://elsewhere.example.mn'],
    });

    expect(saved).toMatchObject({ portalShared: true, origins: ['https://book.example.mn'] });
    expect(corePortal(org)?.name).toBe('Temptation');

    // A portal takes one hotel website: another property's is refused.
    const other = await hotel(client);

    await expect(
      client.website.attach({ propertyId: other.property.id, portalId: shared.id }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    // Off it again: the website gets a portal of its own; the shared one stays the organisation's.
    const own = await client.website.detach({ propertyId: property.id });

    expect(own.portalShared).toBe(false);
    expect(own.portalId).not.toBe(shared.id);
    expect(own.origins).toEqual(['https://book.example.mn']);
    await expect(client.website.detach({ propertyId: property.id })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(
      clientAs(newOrg(), []).website.portals({ propertyId: property.id }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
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

    await client.property.update({ id: place.property.id, policies: 'No pets' });
    await client.room.update({ id: place.rooms[0]?.id ?? '', notes: 'Leaky tap' });
    await client.settings.update({ cancellationPolicy: [{ withinDays: 2, penaltyPercent: 50 }] });
    await client.roomType.create({
      propertyId: place.property.id,
      code: 'OLD',
      name: 'Old wing',
      status: 'inactive',
    });

    const key = await website(client, place.property.id);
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
});
