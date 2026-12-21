import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { describe, expect, it, vi } from 'vite-plus/test';
import { addProduct, setCoreDown } from '#/test/fake-core.ts';
import {
  coreStock,
  coreStockDoc,
  expiredOrHeldInCore,
  outrunNextSend,
  receiveInCore,
  refuseNextSend,
  stockSends,
} from '#/test/fake-stock.ts';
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

/** A hotel with a cafe at no branch or department, selling cola (goods) and tea (a dish). */
const cafe = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client);
  const outlet = await client.outlet.create({ propertyId: place.property.id, name: 'Cafe' });
  const product = await addProduct(org, { name: 'Cola', kind: 'goods', price: 3_000_00 });
  const cola = await client.outlet.addItem({ outletId: outlet.id, productId: product.id });
  const tea = await client.outlet.addItem({ outletId: outlet.id, name: 'Tea', price: 500 });

  return { org, client, place, outlet, product, cola, tea };
};

const stockSyncs = async (org: string) =>
  (await runQueuedJobs(org)).filter((job) => job.name === 'stock_sync');

describe('an outlet’s place in core’s stock', () => {
  it('sells from the organisation’s only place while no outlet names a branch or department', async () => {
    const { org, client, place, outlet, product, cola } = await cafe();

    receiveInCore(org, product.id, null, 3);

    const lobby = await client.outlet.create({ propertyId: place.property.id, name: 'Lobby' });
    const lobbyCola = await client.outlet.addItem({ outletId: lobby.id, productId: product.id });
    const check = await client.check.open({ outletId: outlet.id });
    const other = await client.check.open({ outletId: lobby.id });

    await client.check.addLine({ checkId: check.id, itemId: cola.id, quantity: 2 });
    await client.check.addLine({ checkId: other.id, itemId: lobbyCola.id });

    expect(coreStockDoc(org, 'check', check.id)).toEqual([{ productId: product.id, count: -2 }]);
    expect(coreStock(org, product.id).remainder).toBe(0);
    expect(await client.outlet.get({ id: outlet.id })).toMatchObject({ needsPlace: false });
  });

  it('makes an outlet with neither wait for its place once another names one, and sells its dishes still', async () => {
    const { org, client, place, outlet, product, cola, tea } = await cafe();

    const bar = await client.outlet.create({
      propertyId: place.property.id,
      name: 'Bar',
      departmentId: 'dept-bar',
    });

    const barCola = await client.outlet.addItem({ outletId: bar.id, productId: product.id });

    receiveInCore(org, product.id, null, 1, 'dept-bar');
    expect(await client.outlet.get({ id: outlet.id })).toMatchObject({ needsPlace: true });
    expect(await client.outlet.get({ id: bar.id })).toMatchObject({ needsPlace: false });

    const check = await client.check.open({ outletId: outlet.id });

    await expect(
      client.check.addLine({ checkId: check.id, itemId: cola.id }),
    ).rejects.toMatchObject({
      code: 'NO_STOCK_PLACE',
      data: { outletId: outlet.id, outlet: 'Cafe' },
    });
    await client.check.addLine({ checkId: check.id, itemId: tea.id });

    const folio = await inHouse(client, place);

    await expect(
      client.folio.addCharge({ folioId: folio.id, productId: product.id, outletId: outlet.id }),
    ).rejects.toMatchObject({ code: 'NO_STOCK_PLACE' });

    // A department alone is a place.
    const barCheck = await client.check.open({ outletId: bar.id });

    await client.check.addLine({ checkId: barCheck.id, itemId: barCola.id });
    expect(coreStockDoc(org, 'check', barCheck.id)).toEqual([
      { productId: product.id, departmentId: 'dept-bar', count: -1 },
    ]);
  });

  it('keeps goods where they left when their outlet moves, and moves later ones from the new place', async () => {
    const { org, client, outlet, product, cola } = await cafe();

    await client.outlet.update({ id: outlet.id, branchId: 'branch-a' });
    receiveInCore(org, product.id, 'branch-a', 3);
    receiveInCore(org, product.id, 'branch-b', 3);

    const check = await client.check.open({ outletId: outlet.id });
    const line = await client.check.addLine({ checkId: check.id, itemId: cola.id, quantity: 2 });

    await client.outlet.update({ id: outlet.id, branchId: 'branch-b' });
    await client.check.addLine({ checkId: check.id, itemId: cola.id });

    const split = await client.check.split({ id: check.id, lines: [{ id: line.id, quantity: 1 }] });

    await runQueuedJobs(org);
    expect(coreStockDoc(org, 'check', check.id)).toEqual(
      expect.arrayContaining([
        { productId: product.id, branchId: 'branch-a', count: -1 },
        { productId: product.id, branchId: 'branch-b', count: -1 },
      ]),
    );
    expect(coreStockDoc(org, 'check', split.id)).toEqual([
      { productId: product.id, branchId: 'branch-a', count: -1 },
    ]);
    expect(coreStock(org, product.id, 'branch-a').remainder).toBe(1);
    expect(coreStock(org, product.id, 'branch-b').remainder).toBe(2);
  });
});

describe('what core takes and refuses', () => {
  it('sells nothing from expired or held lots', async () => {
    const { org, client, outlet, product, cola } = await cafe();

    receiveInCore(org, product.id, null, 4);
    expiredOrHeldInCore(org, product.id, '', 2);
    expiredOrHeldInCore(org, product.id, '', 1);

    const check = await client.check.open({ outletId: outlet.id });

    await expect(
      client.check.addLine({ checkId: check.id, itemId: cola.id, quantity: 2 }),
    ).rejects.toMatchObject({ code: 'NO_STOCK', data: { productId: product.id } });
    await client.check.addLine({ checkId: check.id, itemId: cola.id });
    expect(coreStock(org, product.id)).toEqual({ remainder: 3, soonOut: 0, unavailable: 3 });
  });

  it('sends a sale again, newer, when another send of its check got to core first', async () => {
    const { org, client, outlet, product, cola } = await cafe();

    receiveInCore(org, product.id, null, 3);

    const check = await client.check.open({ outletId: outlet.id });

    outrunNextSend(org);
    await client.check.addLine({ checkId: check.id, itemId: cola.id, quantity: 2 });

    expect(stockSends(org).map((send) => send.result)).toEqual(['stale', 'applied']);
    expect(coreStockDoc(org, 'check', check.id)).toEqual([{ productId: product.id, count: -2 }]);
  });

  it('saves a give-back first, logs core’s final refusal once, and retries while core is away', async () => {
    const { org, client, outlet, product, cola } = await cafe();

    receiveInCore(org, product.id, null, 3);

    const sale = async () => {
      const check = await client.check.open({ outletId: outlet.id });

      await client.check.addLine({ checkId: check.id, itemId: cola.id });
      await runQueuedJobs(org);

      return check.id;
    };

    const refused = await sale();

    refuseNextSend(org, new ORPCError('EMPTY_STOCK_PLACE', { status: 409 }));
    await client.check.void({ id: refused, reason: 'Walked out' });
    expect((await stockSyncs(org)).map((job) => job.status)).toEqual([204]);
    expect(coreStockDoc(org, 'check', refused)).toEqual([{ productId: product.id, count: -1 }]);
    expect(await client.check.get({ id: refused })).toMatchObject({ status: 'voided' });

    const unreached = await sale();

    setCoreDown(org, true);
    await client.check.void({ id: unreached, reason: 'Walked out' });
    expect((await stockSyncs(org)).map((job) => job.status >= 500)).toEqual([true]);
  });

  it('gives goods back at the empty place they left, though a named one holds some now', async () => {
    const { org, client, place, outlet, product, cola } = await cafe();

    receiveInCore(org, product.id, null, 3);

    const check = await client.check.open({ outletId: outlet.id });
    const line = await client.check.addLine({ checkId: check.id, itemId: cola.id, quantity: 2 });

    await client.outlet.create({ propertyId: place.property.id, name: 'Bar', branchId: 'b-bar' });
    receiveInCore(org, product.id, 'b-bar', 5);

    await client.check.updateLine({ id: line.id, quantity: 1 });
    expect(coreStock(org, product.id).remainder).toBe(2);
    await client.check.void({ id: check.id, reason: 'Left' });
    await runQueuedJobs(org);
    expect(coreStock(org, product.id).remainder).toBe(3);
  });
});
