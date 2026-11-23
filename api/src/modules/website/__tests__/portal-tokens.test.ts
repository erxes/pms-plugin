import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { guest } from '#/test/booking.ts';
import { addCustomer } from '#/test/fake-core.ts';
import { corePortal } from '#/test/fake-portals.ts';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';
import { fakeCustomerTokens, fakePortalTokens } from '#/test/session.ts';
import { sender, servedApp, WEBSITE_ORIGINS, websiteCaller, websiteKey } from '#/test/website.ts';

const address = servedApp();
const call = websiteCaller(address);
const send = sender(address);

let tokenFor: Awaited<ReturnType<typeof fakeCustomerTokens>>;

beforeAll(async () => {
  tokenFor = await fakeCustomerTokens();
});

const Mine = z.array(z.object({ number: z.string() }));

/** A hotel's website with its portal token, and a guest signed in to it. */
const signedInHotel = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client, 1);
  const key = await websiteKey(client, place.property.id);
  const customer = addCustomer(org, { firstName: 'Saraa', primaryEmail: guest.email });
  const token = await tokenFor(org, customer.id);

  return { org, client, place, key, customer, token };
};

const preflight = (origin: string) =>
  fetch(`${address()}/portal/v1/me/reservations`, {
    method: 'OPTIONS',
    headers: {
      origin,
      'access-control-request-method': 'GET',
      'access-control-request-headers': 'authorization, x-portal-token',
    },
  });

describe('portal tokens', () => {
  it("serves only a live token for a portal of the organisation's website while its API is on", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const key = await websiteKey(client, place.property.id);
    const { portalId } = await client.website.get({ propertyId: place.property.id });
    const portalToken = await fakePortalTokens();

    if (!portalId) throw new Error('The website must be a portal in core');

    expect((await call('/properties', key)).status).toBe(200);
    expect((await call('/properties')).body).toMatchObject({ message: 'Portal token required' });

    for (const wrong of [
      'not-a-token',
      await portalToken(org, portalId, '-1m'),
      await portalToken(org, 'another-plugins-portal'),
      await portalToken(newOrg(), portalId),
    ]) {
      expect(await call('/properties', wrong)).toMatchObject({
        status: 401,
        body: { message: 'Invalid portal token' },
      });
    }

    await client.website.update({ propertyId: place.property.id, enabled: false, access: [] });

    expect((await call('/properties', key)).status).toBe(401);
  });
  it("serves core's agent with its guest token alone while the hotel's website API is on", async () => {
    const signed = await signedInHotel();
    const agent = await tokenFor(signed.org, signed.customer.id, '15m', undefined, 'agent-1');
    const otherWebsite = await tokenFor(signed.org, signed.customer.id, '15m', 'shop', 'agent-1');

    expect(await send('/portal/v1/properties', { token: agent })).toMatchObject({
      status: 200,
      body: { items: [{ id: signed.place.property.id }] },
    });
    expect((await send('/portal/v1/me', { token: agent })).status).toBe(200);
    // A guest's own token needs the portal's.
    expect(await send('/portal/v1/me', { token: signed.token })).toMatchObject({
      status: 401,
      body: { message: 'Portal token required' },
    });
    expect((await send('/portal/v1/properties')).status).toBe(401);
    expect((await send('/portal/v1/properties', { token: otherWebsite })).status).toBe(401);

    await signed.client.website.update({
      propertyId: signed.place.property.id,
      enabled: false,
      access: [],
    });

    expect((await send('/portal/v1/properties', { token: agent })).status).toBe(401);
    expect((await send('/portal/v1/properties', { key: signed.key })).status).toBe(401);
  });

  it('serves web and mobile apps with a publishable key, and a secret key only to servers', async () => {
    const { org, key, token } = await signedInHotel();
    const portalId = corePortal(org)?.id ?? '';
    const portalToken = await fakePortalTokens();
    const [site] = WEBSITE_ORIGINS;

    if (!site) throw new Error('The website must have a web address');

    const published = await portalToken(org, portalId, '15m', {
      kind: 'publishable',
      origin: site,
    });

    const fromSite = await fetch(`${address()}/portal/v1/me`, {
      headers: { origin: site, 'x-portal-token': published, authorization: `Bearer ${token}` },
    });

    expect(fromSite.status).toBe(200);
    expect(fromSite.headers.get('access-control-allow-origin')).toBe(site);
    expect(
      await send('/portal/v1/me', { key: published, token, origin: 'https://evil.example.com' }),
    ).toMatchObject({ status: 403, body: { code: 'ORIGIN_NOT_ALLOWED' } });
    // A secret key's token never works from a browser.
    expect(await send('/portal/v1/properties', { key, origin: site })).toMatchObject({
      status: 403,
      body: { code: 'ORIGIN_NOT_ALLOWED' },
    });
    // A mobile app: the publishable key's token, no origin.
    const app = await portalToken(org, portalId, '15m', { kind: 'publishable' });

    expect((await send('/portal/v1/me', { key: app, token })).status).toBe(200);
    expect((await send('/portal/v1/me', { key: app })).status).toBe(401);
    expect((await preflight(site)).status).toBe(204);
  });

  it("keeps the old addresses while sites move, a browser at /customer only on the website's web addresses", async () => {
    const { key, token } = await signedInHotel();

    expect((await send('/public/v1/properties', { key })).status).toBe(200);
    expect((await send('/public/v1/me', { key, token })).status).toBe(200);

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
    expect(Mine.parse((await send('/customer/reservations', { token })).body)).toEqual([]);
  });
});
