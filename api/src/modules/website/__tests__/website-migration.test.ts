import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { expect, it } from 'vite-plus/test';
import { db, withOrg } from '#/db/client.ts';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';

const legacyWebsite = async (orgId: string, propertyIds: string[]) => {
  await withOrg(orgId, (tx) =>
    tx.execute(sql`
    INSERT INTO pms_website_access
      (id, org_id, enabled, key_hash, key_preview, access, property_ids, origins, core_website_id)
    VALUES
      (${orgId}, ${orgId}, true, ${'a'.repeat(64)}, 'sk_…aaaa',
       ARRAY['catalog'], ${sql.param(propertyIds)}, ARRAY['https://old.example.org'], ${orgId})
  `),
  );
};

const migration = (name: string) =>
  readFileSync(new URL(`../../../../drizzle/${name}.sql`, import.meta.url), 'utf8');

it('keeps a single property website as a portal and retires a key shared by several properties', async () => {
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
    DROP INDEX pms_website_access_org_portal_key;
    ALTER TABLE pms_website_access RENAME COLUMN portal_id TO core_website_id;
    ALTER TABLE pms_website_access ADD COLUMN key_hash text, ADD COLUMN key_preview text;
    ALTER TABLE pms_website_access
      ADD COLUMN name text NOT NULL DEFAULT 'Hotel website',
      ADD COLUMN origins text[] NOT NULL DEFAULT '{}';
    CREATE UNIQUE INDEX pms_website_access_org_key ON pms_website_access (org_id);
  `);

  await legacyWebsite(org, [single.property.id]);
  await legacyWebsite(sharedOrg, []);

  await db.transaction((tx) => tx.execute(sql.raw(migration('0020_property_websites'))));
  await db.transaction((tx) => tx.execute(sql.raw(migration('0021_portals'))));
  await db.transaction((tx) => tx.execute(sql.raw(migration('0022_deep_gorgon'))));
  await db.transaction((tx) => tx.execute(sql.raw(migration('0023_magenta_luckman'))));

  await expect(client.website.get({ propertyId: single.property.id })).resolves.toMatchObject({
    enabled: true,
    access: ['catalog'],
    portalId: org,
  });

  for (const place of [first, second]) {
    await expect(shared.website.get({ propertyId: place.property.id })).resolves.toMatchObject({
      enabled: false,
      portalId: null,
    });
  }
});
