import { describe, expect, it } from 'vite-plus/test';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';
import { fakePortalTokens } from '#/test/session.ts';
import { servedApp, websiteCaller, websiteKey } from '#/test/website.ts';

const address = servedApp();
const call = websiteCaller(address);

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
});
