import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { expect, it } from 'vite-plus/test';
import { db } from '#/db/client.ts';
import { restaurant } from '#/modules/reports/__tests__/restaurantSetup.ts';

const MIGRATION = readFileSync(
  new URL('../../../../drizzle/0073_check_order_type.sql', import.meta.url),
  'utf8',
);

it("marks the checks opened for a guest's room as room service, and no other", async () => {
  const { client, kitchen, reservation } = await restaurant();

  const room = await client.check.open({
    outletId: kitchen.id,
    roomReservationId: reservation.id,
  });

  const table = await client.check.open({ outletId: kitchen.id });

  // As a deploy runs it: by the tables' owner, for no organisation.
  await db.transaction(async (tx) => {
    await tx.execute(sql`ALTER TABLE pms_checks DROP COLUMN order_type`);

    for (const statement of MIGRATION.split('--> statement-breakpoint')) {
      await tx.execute(sql.raw(statement));
    }
  });

  await expect(client.check.get({ id: room.id })).resolves.toMatchObject({
    orderType: 'room_service',
  });
  await expect(client.check.get({ id: table.id })).resolves.toMatchObject({ orderType: 'dine_in' });
});

it('keeps row-level security forced on checks', async () => {
  const { rows } = await db.execute(
    sql`SELECT relforcerowsecurity AS forced FROM pg_class WHERE relname = 'pms_checks'`,
  );

  expect(rows).toEqual([{ forced: true }]);
});
