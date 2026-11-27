import { eq, inArray, sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { db, withOrg } from '#/db/client.ts';
import { pricingRules } from '#/db/schema/pricing.ts';
import { properties } from '#/db/schema/property.ts';
import { clientAs, newOrg } from '#/test/helpers.ts';

/** Wait until the competing API calls reach the open transaction before allowing it to commit. */
const waiting = async () => {
  const { rows } = await db.execute<{ value: number }>(sql`
    select count(*)::int as value from pg_stat_activity
    where datname=current_database() and wait_event_type='Lock'
  `);

  return rows[0]?.value ?? 0;
};

const setup = async () => {
  const orgId = newOrg();
  const client = clientAs(orgId);

  const property = await client.property.create({
    code: 'A',
    name: 'Hotel',
    currency: 'MNT',
    timezone: 'UTC',
  });

  const create = (name: string) =>
    client.pricingRule.create({
      propertyId: property.id,
      name,
      kind: 'room',
      settings: { method: 'fixed', value: 100 },
    });

  return { orgId, propertyId: property.id, create };
};

describe('concurrent changes in pricing administration', () => {
  it('binds a new rule to the currency being saved by the property manager', async () => {
    const { orgId, propertyId, create } = await setup();

    const currencyChange = await withOrg(orgId, async (tx) => {
      await tx
        .select({ id: properties.id })
        .from(properties)
        .where(eq(properties.id, propertyId))
        .for('update');
      await tx.update(properties).set({ currency: 'EUR' }).where(eq(properties.id, propertyId));
      const pending = create('EUR winter rate');
      await vi.waitFor(async () => expect(await waiting()).toBe(1), {
        timeout: 3000,
        interval: 10,
      });

      return { pending };
    });

    await expect(currencyChange.pending).resolves.toMatchObject({ currency: 'EUR', propertyId });
  });

  it('lets managers read the committed draft and checks publish permission again for waiting writes', async () => {
    const { orgId, create } = await setup();
    const renaming = await create('Original name');
    const deleting = await create('Keep me');
    const reading = await create('Still a draft');
    const manager = clientAs(orgId, [PERMISSIONS.rateManage]).pricingRule;

    const publication = await withOrg(orgId, async (tx) => {
      await tx
        .update(pricingRules)
        .set({ status: 'active' })
        .where(inArray(pricingRules.id, [renaming.id, deleting.id, reading.id]));
      let readFinished = false;

      const read = manager.get({ id: reading.id }).finally(() => {
        readFinished = true;
      });

      const writes = Promise.allSettled([
        manager.update({ id: renaming.id, name: 'Renamed' }),
        manager.remove({ id: deleting.id }),
      ]);

      await vi.waitFor(
        async () => {
          const locks = await waiting();
          expect(locks === 3 || (locks === 2 && readFinished)).toBe(true);
        },
        { timeout: 3000, interval: 10 },
      );

      return { read, writes };
    });

    await expect(publication.read).resolves.toMatchObject({ status: 'draft' });

    const refusal = {
      status: 'rejected',
      reason: { code: 'NOT_ALLOWED', data: { permission: PERMISSIONS.ratePublish } },
    };

    expect(await publication.writes).toMatchObject([refusal, refusal]);
    await expect(manager.get({ id: renaming.id })).resolves.toMatchObject({
      status: 'active',
      name: 'Original name',
    });
    await expect(manager.get({ id: deleting.id })).resolves.toMatchObject({
      status: 'active',
      name: 'Keep me',
    });
  });
});
