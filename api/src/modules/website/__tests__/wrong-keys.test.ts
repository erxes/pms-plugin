import { describe, expect, it } from 'vite-plus/test';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';
import { servedApp, websiteCaller, websiteKey } from '#/test/website.ts';

const address = servedApp();
const call = websiteCaller(address);

describe('wrong website keys', () => {
  it('stops checking keys from an address that sent thirty wrong ones, and still serves a good one', async () => {
    const org = newOrg();
    const client = clientAs(org);

    const place = await hotel(client, 1);

    const key = await websiteKey(client, place.property.id);
    const wrong = `sk_${org}_${'0'.repeat(64)}`;

    expect((await call('/properties', key)).status).toBe(200);

    const answers: number[] = [];

    for (let attempt = 0; attempt < 31; attempt += 1) {
      answers.push((await call('/properties', wrong)).status);
    }

    expect(answers.slice(0, 30)).toEqual(Array.from({ length: 30 }, () => 401));
    expect(answers[30]).toBe(429);

    // The hotel's own key was good a moment ago: it keeps working through the flood.
    expect((await call('/properties', key)).status).toBe(200);

    // A key the hotel replaced is forgotten at once, flood or not.
    await client.website.replaceKey({ propertyId: place.property.id });
    expect((await call('/properties', key)).status).toBe(429);
  });
});
