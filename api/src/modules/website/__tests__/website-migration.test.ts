import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { expect, it } from 'vite-plus/test';
import { db, withOrg } from '#/db/client.ts';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';
import { servedApp, websiteCaller } from '#/test/website.ts';
import { hashKey } from '../services/keys.ts';

const call = websiteCaller(servedApp());

const legacyKey = async (orgId: string, propertyIds: string[]) => {
  const key = `sk_${orgId}_${'a'.repeat(64)}`;

  await withOrg(orgId, (tx) =>
    tx.execute(sql`
    INSERT INTO pms_website_access
      (id, org_id, enabled, key_hash, key_preview, access, property_ids, origins, core_website_id)
    VALUES
      (${orgId}, ${orgId}, true, ${hashKey(key).toString('hex')}, 'sk_…aaaa',
       ARRAY['catalog'], ${sql.param(propertyIds)}, ARRAY['https://old.example.org'], ${orgId})
  `),
  );

  return key;
};

it('keeps a single property website and retires a key shared by several properties', async () => {
  const org = newOrg();
  const client = clientAs(org);
  const single = await hotel(client);

  await hotel(client);

  const sharedOrg = newOrg();
  const shared = clientAs(sharedOrg);
  const first = await hotel(shared);
  const second = await hotel(shared);

  await db.execute(sql`
    ALTER TABLE pms_website_access
      DROP CONSTRAINT pms_website_access_enabled_property_check,
      DROP COLUMN property_id,
      DROP COLUMN domain;
    DROP INDEX pms_website_access_org_hash_key;
    DROP INDEX pms_website_access_org_core_website_key;
    CREATE UNIQUE INDEX pms_website_access_org_key ON pms_website_access (org_id);
  `);

  const keptKey = await legacyKey(org, [single.property.id]);
  const sharedKey = await legacyKey(sharedOrg, []);

  const migration = readFileSync(
    new URL('../../../../drizzle/0020_property_websites.sql', import.meta.url),
    'utf8',
  );

  await db.transaction((tx) => tx.execute(sql.raw(migration)));

  const kept = await call(`/properties/${single.property.id}`, keptKey);

  expect(kept.status).toBe(200);
  expect(kept.body.id).toBe(single.property.id);
  await expect(client.website.get({ propertyId: single.property.id })).resolves.toMatchObject({
    keyPreview: 'sk_…aaaa',
    websiteId: org,
    origins: ['https://old.example.org'],
  });
  expect((await call('/properties', sharedKey)).status).toBe(401);

  for (const place of [first, second]) {
    await expect(shared.website.get({ propertyId: place.property.id })).resolves.toMatchObject({
      enabled: false,
      keyPreview: null,
      websiteId: null,
    });
  }
});
