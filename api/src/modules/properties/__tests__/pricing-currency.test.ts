import { sql } from 'drizzle-orm';
import { expect, it, vi } from 'vite-plus/test';
import { db, withOrg } from '#/db/client.ts';
import { clientAs, newOrg } from '#/test/helpers.ts';

const waitForBlocked = (count: number) =>
  vi.waitFor(
    async () => {
      const { rows } = await db.execute<{ waiting: number }>(sql`
        select count(*)::int as waiting from pg_stat_activity
        where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0
      `);

      expect(rows[0]?.waiting).toBe(count);
    },
    { timeout: 3000, interval: 10 },
  );

it('keeps the original currency when the first room price is being saved concurrently', async () => {
  const org = newOrg();
  const client = clientAs(org);

  const { id } = await client.property.create({
    code: 'CAMP',
    name: 'Camp',
    timezone: 'Asia/Ulaanbaatar',
    currency: 'MNT',
  });

  const both = await withOrg(org, async (tx) => {
    // Pause the first price after it reads its currency, while the other request tries to change it.
    await tx.execute(sql`lock table pms_pricing_rules in exclusive mode`);

    const rule = client.pricingRule.create({
      propertyId: id,
      kind: 'room',
      name: 'Opening price',
      settings: { method: 'fixed', value: 50_000 },
    });

    await waitForBlocked(1);
    const currency = client.property.update({ id, currency: 'USD' });
    const result = Promise.allSettled([rule, currency]);
    await waitForBlocked(2);

    return { result };
  });

  expect(await both.result).toMatchObject([
    { status: 'fulfilled', value: { currency: 'MNT' } },
    { status: 'rejected', reason: { code: 'CURRENCY_IN_USE', data: { currency: 'MNT' } } },
  ]);
  await expect(client.property.get({ id })).resolves.toMatchObject({ currency: 'MNT' });
});
