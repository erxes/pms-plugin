import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { addProduct, setCoreDown } from '#/test/fake-core.ts';
import {
  coreStock,
  coreStockDoc,
  receiveInCore,
  setStockDown,
  setStockSlow,
  stockSends,
} from '#/test/fake-stock.ts';
import { addMember, sentNotifications } from '#/test/fake-team.ts';
import { clientAs, givePmsRole, hotel, newOrg } from '#/test/helpers.ts';
import { JOB_TOKEN, runQueuedJobs, serveApi } from '#/test/jobs.ts';
import { servedApp, websiteCaller, websiteKey } from '#/test/website.ts';

vi.mock('@erxes/plugin-sdk', async (original) => ({
  ...(await original<typeof Sdk>()),
  verifyCoreJob: async (authorization: string | undefined, body: string) => {
    if (authorization !== `Bearer ${JOB_TOKEN}`) throw new Error('invalid signature');

    return PluginJobDelivery.parse(JSON.parse(body));
  },
}));

serveApi();

const call = websiteCaller(servedApp());

const BRANCH = 'branch-bar';

/** A bar at a core branch with 1 beer on the shelf, a member who runs it and one who doesn't. */
const bar = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client);

  const outlet = await client.outlet.create({
    propertyId: place.property.id,
    name: 'Bar',
    branchId: BRANCH,
  });

  const product = await addProduct(org, { name: 'Beer', kind: 'goods', price: 8_000_00 });
  const beer = await client.outlet.addItem({ outletId: outlet.id, productId: product.id });
  const [table] = await client.outlet.addTables({ outletId: outlet.id, names: ['5'] });

  receiveInCore(org, product.id, BRANCH, 1);
  addMember(org, `barman-${org}`, 'member', true, [PERMISSIONS.outletManage]);
  addMember(org, `waiter-${org}`, 'member', true, [PERMISSIONS.checkWork]);
  await givePmsRole(org, `barman-${org}`, [PERMISSIONS.outletManage]);
  await givePmsRole(org, `waiter-${org}`, [PERMISSIONS.checkWork]);

  return { org, client, place, outlet, product, beer, table: table?.id ?? '' };
};

const onShelf = (org: string, productId: string) => coreStock(org, productId, BRANCH).remainder;

const belowZero = (org: string) =>
  sentNotifications(org).filter((notification) => notification.kind === 'pms.stock.below_zero');

describe('a counter while core is out of reach', () => {
  it('sells on, sends the check once core is back, and tells the bar’s managers it is short', async () => {
    const { org, client, outlet, product, beer } = await bar();
    const check = await client.check.open({ outletId: outlet.id });

    setCoreDown(org, true);
    await expect(
      client.check.addLine({ checkId: check.id, itemId: beer.id, quantity: 3 }),
    ).resolves.toMatchObject({ quantity: 3 });
    await runQueuedJobs(org);
    expect(coreStockDoc(org, 'check', check.id)).toBeUndefined();

    setCoreDown(org, false);
    await runQueuedJobs(org, true);

    expect(coreStockDoc(org, 'check', check.id)).toEqual([
      { productId: product.id, branchId: BRANCH, count: -3 },
    ]);
    expect(stockSends(org).at(-1)).toMatchObject({ requireStock: false, result: 'applied' });
    expect(onShelf(org, product.id)).toBe(-2);
    expect(belowZero(org)).toEqual([
      expect.objectContaining({
        userIds: [`barman-${org}`],
        title: 'Stock below zero: Beer at Bar, 2 short',
        link: `/pms/outlets/${outlet.id}?property=${outlet.propertyId}`,
      }),
    ]);

    // The job runs again: the managers heard once.
    await runQueuedJobs(org, true);
    expect(belowZero(org)).toHaveLength(1);
    expect((await client.check.get({ id: check.id })).lines).toEqual([
      expect.objectContaining({ name: 'Beer', quantity: 3 }),
    ]);
  });

  it('treats a core slower than the counter waits as out of reach', async () => {
    const { org, client, outlet, product, beer } = await bar();
    const check = await client.check.open({ outletId: outlet.id });

    setStockSlow(org, 5_000);

    const started = Date.now();

    await client.check.addLine({ checkId: check.id, itemId: beer.id, quantity: 2 });
    expect(Date.now() - started).toBeLessThan(4_000);

    setStockSlow(org, 0);
    await runQueuedJobs(org);
    expect(onShelf(org, product.id)).toBe(-1);
    expect(belowZero(org)).toHaveLength(1);
  });

  it('still refuses what core says the shelf lacks when core answers', async () => {
    const { org, client, outlet, product, beer } = await bar();
    const check = await client.check.open({ outletId: outlet.id });

    await expect(
      client.check.addLine({ checkId: check.id, itemId: beer.id, quantity: 2 }),
    ).rejects.toMatchObject({ code: 'NO_STOCK', data: { productId: product.id } });
    expect((await client.check.get({ id: check.id })).lines).toEqual([]);
    expect(onShelf(org, product.id)).toBe(1);
  });
});

describe('a guest ordering online while core’s stock is out of reach', () => {
  it('is refused, and nothing is held', async () => {
    const { org, client, place, product, beer, table } = await bar();
    const key = await websiteKey(client, place.property.id);

    setStockDown(org, true);
    await expect(
      call(`/tables/${table}/orders`, key, {
        lines: [{ dishId: beer.id, quantity: 1 }],
        idempotencyKey: 'order-offline',
      }),
    ).resolves.toMatchObject({ status: 503 });

    setStockDown(org, false);
    await runQueuedJobs(org);
    expect(coreStock(org, product.id, BRANCH)).toEqual({
      remainder: 1,
      soonOut: 0,
      unavailable: 0,
    });
  });
});
