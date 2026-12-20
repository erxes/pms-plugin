import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { addProduct } from '#/test/fake-core.ts';
import { coreStock, coreStockDoc, receiveInCore, stockSends } from '#/test/fake-stock.ts';
import { inHouse } from '#/test/folio.ts';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';
import { JOB_TOKEN, runQueuedJobs, serveApi } from '#/test/jobs.ts';

vi.mock('@erxes/plugin-sdk', async (original) => ({
  ...(await original<typeof Sdk>()),
  verifyCoreJob: async (authorization: string | undefined, body: string) => {
    if (authorization !== `Bearer ${JOB_TOKEN}`) throw new Error('invalid signature');

    return PluginJobDelivery.parse(JSON.parse(body));
  },
}));

serveApi();

const BRANCH = 'branch-bar';

/** A hotel's bar at a core branch, selling beer (goods, 3 on the shelf) and soup (a dish). */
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
  const soup = await client.outlet.addItem({ outletId: outlet.id, name: 'Soup', price: 1_000 });

  receiveInCore(org, product.id, BRANCH, 3);

  return { org, client, place, outlet, product, beer, soup };
};

const onShelf = (org: string, productId: string) => coreStock(org, productId, BRANCH).remainder;

describe('a check’s goods in core’s stock', () => {
  it('takes goods from the bar as they go on the check and refuses more than the shelf holds', async () => {
    const { org, client, outlet, product, beer, soup } = await bar();
    const check = await client.check.open({ outletId: outlet.id });

    const line = await client.check.addLine({ checkId: check.id, itemId: beer.id, quantity: 2 });

    expect(onShelf(org, product.id)).toBe(1);
    await expect(
      client.check.addLine({ checkId: check.id, itemId: beer.id, quantity: 2 }),
    ).rejects.toMatchObject({ code: 'NO_STOCK', data: { productId: product.id, name: 'Beer' } });
    await expect(client.check.updateLine({ id: line.id, quantity: 4 })).rejects.toMatchObject({
      code: 'NO_STOCK',
    });

    const sent = stockSends(org).length;

    await client.check.addLine({ checkId: check.id, itemId: soup.id });
    expect(stockSends(org)).toHaveLength(sent);
    expect((await client.check.get({ id: check.id })).lines).toEqual([
      expect.objectContaining({ name: 'Beer', quantity: 2 }),
      expect.objectContaining({ name: 'Soup', quantity: 1 }),
    ]);
    expect(onShelf(org, product.id)).toBe(1);
  });

  it('gives goods back when a line comes off or the check is voided, and counts a retry once', async () => {
    const { org, client, outlet, product, beer } = await bar();
    const check = await client.check.open({ outletId: outlet.id });
    const line = await client.check.addLine({ checkId: check.id, itemId: beer.id, quantity: 2 });

    await client.check.removeLine({ id: line.id });
    await runQueuedJobs(org);
    expect(coreStockDoc(org, 'check', check.id)).toEqual([]);
    expect(onShelf(org, product.id)).toBe(3);

    await client.check.addLine({ checkId: check.id, itemId: beer.id });
    expect(onShelf(org, product.id)).toBe(2);
    await client.check.void({ id: check.id, reason: 'Left' });
    await runQueuedJobs(org);
    expect(onShelf(org, product.id)).toBe(3);

    // Core gets every send again, as a retry would: nothing counts twice.
    await runQueuedJobs(org, true);
    expect(onShelf(org, product.id)).toBe(3);
    expect(coreStockDoc(org, 'check', check.id)).toEqual([]);
  });

  it('keeps goods taken when a check splits or closes on a folio', async () => {
    const { org, client, place, outlet, product, beer } = await bar();
    const check = await client.check.open({ outletId: outlet.id });
    const line = await client.check.addLine({ checkId: check.id, itemId: beer.id, quantity: 3 });

    const other = await client.check.split({ id: check.id, lines: [{ id: line.id, quantity: 1 }] });
    await runQueuedJobs(org);

    expect(coreStockDoc(org, 'check', check.id)).toEqual([
      { productId: product.id, branchId: BRANCH, count: -2 },
    ]);
    expect(coreStockDoc(org, 'check', other.id)).toEqual([
      { productId: product.id, branchId: BRANCH, count: -1 },
    ]);

    const folio = await inHouse(client, place);
    const { reservationId } = folio;

    await client.check.chargeToRoom({ id: check.id, reservationId: reservationId ?? '' });
    await client.check.bill({ id: other.id });
    await runQueuedJobs(org);
    expect(onShelf(org, product.id)).toBe(0);
  });

  it('sells no goods at an outlet without a branch, and still sells its dishes', async () => {
    const { org, client, place, product } = await bar();
    const cafe = await client.outlet.create({ propertyId: place.property.id, name: 'Cafe' });
    const beer = await client.outlet.addItem({ outletId: cafe.id, productId: product.id });
    const tea = await client.outlet.addItem({ outletId: cafe.id, name: 'Tea', price: 500 });
    const check = await client.check.open({ outletId: cafe.id });

    await expect(
      client.check.addLine({ checkId: check.id, itemId: beer.id }),
    ).rejects.toMatchObject({
      code: 'NO_STOCK_PLACE',
      data: { outletId: cafe.id, outlet: 'Cafe' },
    });
    await client.check.addLine({ checkId: check.id, itemId: tea.id });

    await client.outlet.update({ id: cafe.id, branchId: 'branch-cafe' });
    receiveInCore(org, product.id, 'branch-cafe', 1);
    await client.check.addLine({ checkId: check.id, itemId: beer.id });
    expect(coreStock(org, product.id, 'branch-cafe').remainder).toBe(0);
  });
});

describe('a goods charge on a folio', () => {
  it('takes the minibar’s goods even below 0, names its outlet, and gives them back when voided', async () => {
    const { org, client, place, product } = await bar();

    const minibar = await client.outlet.create({
      propertyId: place.property.id,
      name: 'Minibar',
      branchId: 'branch-rooms',
      departmentId: 'housekeeping',
    });

    const folio = await inHouse(client, place);

    await expect(
      client.folio.addCharge({ folioId: folio.id, productId: product.id, quantity: 2 }),
    ).rejects.toMatchObject({ code: 'STOCK_OUTLET_REQUIRED' });

    const charge = await client.folio.addCharge({
      folioId: folio.id,
      productId: product.id,
      outletId: minibar.id,
      quantity: 2,
    });

    await runQueuedJobs(org);
    expect(coreStockDoc(org, 'folioCharge', charge.id)).toEqual([
      { productId: product.id, branchId: 'branch-rooms', departmentId: 'housekeeping', count: -2 },
    ]);
    expect(coreStock(org, product.id, 'branch-rooms', 'housekeeping').remainder).toBe(-2);

    await client.folio.voidItem({ itemId: charge.id, reason: 'Not taken' });
    await runQueuedJobs(org);
    expect(coreStock(org, product.id, 'branch-rooms', 'housekeeping').remainder).toBe(0);
  });
});
