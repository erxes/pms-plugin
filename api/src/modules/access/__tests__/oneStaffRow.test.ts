import { readFileSync } from 'node:fs';
import { eq, sql } from 'drizzle-orm';
import { expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { db, withOrg } from '#/db/client.ts';
import { staff } from '#/db/schema/staff.ts';
import { ALL, clientAs, hotel, newOrg } from '#/test/helpers.ts';

const MIGRATION = readFileSync(
  new URL('../../../../drizzle/0075_staff_one_row.sql', import.meta.url),
  'utf8',
);

it('keeps the row with a role, then the latest, when a member had several', async () => {
  const org = newOrg();
  const owner = clientAs(org, ALL, `owner-${org}`, 'owner');
  const a = (await hotel(owner, 1)).property.id;
  const b = (await hotel(owner, 1)).property.id;
  const role = await owner.role.create({ name: 'Харагч', permissions: [PERMISSIONS.view] });
  const older = new Date('2026-01-01T00:00:00Z');
  const newer = new Date('2026-02-01T00:00:00Z');

  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.org_id', ${org}, true)`);
    // The table as 0070 left it: a member could have a row for each property.
    await tx.execute(sql`
      ALTER TABLE pms_staff DROP CONSTRAINT pms_staff_org_user_key,
      ADD CONSTRAINT pms_staff_org_user_property_key UNIQUE (org_id, user_id, property_id)`);
    await tx.insert(staff).values([
      { orgId: org, userId: 'given', propertyId: a, roleId: role.id, updatedAt: older },
      { orgId: org, userId: 'given', propertyId: b, updatedAt: newer },
      { orgId: org, userId: 'moved', propertyId: a, updatedAt: older },
      { orgId: org, userId: 'moved', propertyId: b, updatedAt: newer },
    ]);

    for (const statement of MIGRATION.split('--> statement-breakpoint')) {
      await tx.execute(sql.raw(statement));
    }
  });

  const rows = await withOrg(org, (tx) =>
    tx
      .select({ userId: staff.userId, propertyId: staff.propertyId })
      .from(staff)
      .where(eq(staff.orgId, org))
      .orderBy(staff.userId),
  );

  expect(rows).toEqual([
    { userId: 'given', propertyId: a },
    { userId: 'moved', propertyId: b },
  ]);
});
