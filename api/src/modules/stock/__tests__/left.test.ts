import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { inOrder } from '#/lib/sequence.ts';
import { addProduct } from '#/test/fake-core.ts';
import {
  expiredOrHeldInCore,
  receiveInCore,
  reserveInCore,
  setStockDown,
} from '#/test/fake-stock.ts';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';

const BRANCH = 'branch-bar';

/** A bar with 3 beers on the shelf, wine it never received, and soup, which has no stock. */
const bar = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const { property } = await hotel(client);

  const outlet = await client.outlet.create({
    propertyId: property.id,
    name: 'Bar',
    branchId: BRANCH,
  });

  const product = await addProduct(org, { name: 'Beer', kind: 'goods', price: 8_000_00 });
  const never = await addProduct(org, { name: 'Wine', kind: 'goods', price: 9_000_00 });
  const beer = await client.outlet.addItem({ outletId: outlet.id, productId: product.id });
  const wine = await client.outlet.addItem({ outletId: outlet.id, productId: never.id });

  await client.outlet.addItem({ outletId: outlet.id, name: 'Soup', price: 1_000 });
  receiveInCore(org, product.id, BRANCH, 3);

  const left = async () => {
    const rows = await client.outlet.stock({ outletId: outlet.id });

    return Object.fromEntries(rows.map((row) => [row.itemId, row.left]));
  };

  return { org, client, property, outlet, product, beer, wine, left };
};

describe('what an outlet has left to sell', () => {
  it('counts each goods line at the outlet’s place, and leaves dishes out', async () => {
    const { org, product, beer, wine, left } = await bar();

    receiveInCore(org, product.id, 'another-branch', 50);

    expect(await left()).toEqual({ [beer.id]: 3, [wine.id]: 0 });
  });

  it('drops as goods go on a check, down to none', async () => {
    const { client, outlet, beer, left } = await bar();
    const check = await client.check.open({ outletId: outlet.id });

    await client.check.addLine({ checkId: check.id, itemId: beer.id, quantity: 2 });
    expect((await left())[beer.id]).toBe(1);

    await client.check.addLine({ checkId: check.id, itemId: beer.id });
    expect((await left())[beer.id]).toBe(0);
  });

  it('leaves out expired and held goods', async () => {
    const { org, product, beer, left } = await bar();

    expiredOrHeldInCore(org, product.id, BRANCH, 2);
    expect((await left())[beer.id]).toBe(1);
  });

  it('leaves out what an open order elsewhere reserved', async () => {
    const { org, product, beer, left } = await bar();

    reserveInCore(org, product.id, BRANCH, 2);
    expect((await left())[beer.id]).toBe(1);
  });

  it('counts only the outlet’s department when it has one', async () => {
    const { org, client, property, product } = await bar();

    const lounge = await client.outlet.create({
      propertyId: property.id,
      name: 'Lounge',
      branchId: BRANCH,
      departmentId: 'department-lounge',
    });

    const beer = await client.outlet.addItem({ outletId: lounge.id, productId: product.id });

    receiveInCore(org, product.id, BRANCH, 7, 'department-lounge');

    expect(await client.outlet.stock({ outletId: lounge.id })).toEqual([
      { itemId: beer.id, left: 7 },
    ]);
  });

  it('counts every line of a menu with more than 100 goods', async () => {
    const { org, client, outlet, left } = await bar();
    const numbers = Array.from({ length: 101 }, (_, index) => index + 1);
    const wanted = new Map<string, number>();

    await inOrder(numbers, async (number) => {
      const goods = await addProduct(org, { name: `Snack ${number}`, kind: 'goods', price: 1_000 });
      const item = await client.outlet.addItem({ outletId: outlet.id, productId: goods.id });

      receiveInCore(org, goods.id, BRANCH, number);
      wanted.set(item.id, number);
    });

    expect(await left()).toMatchObject(Object.fromEntries(wanted));
  });

  it('says nothing for an outlet waiting for its place', async () => {
    const { client, property, product } = await bar();
    const cafe = await client.outlet.create({ propertyId: property.id, name: 'Cafe' });

    await client.outlet.addItem({ outletId: cafe.id, productId: product.id });
    expect(await client.outlet.stock({ outletId: cafe.id })).toEqual([]);
  });

  it('fails while core’s stock does not answer, rather than say sold out', async () => {
    const { org, left } = await bar();

    setStockDown(org, true);
    await expect(left()).rejects.toMatchObject({ status: 503 });
  });

  it('is only for members who work the outlet’s organisation and checks', async () => {
    const { org, outlet } = await bar();
    const input = { outletId: outlet.id };

    await expect(clientAs(newOrg()).outlet.stock(input)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      clientAs(org, [PERMISSIONS.maintenanceManage]).outlet.stock(input),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });
});
