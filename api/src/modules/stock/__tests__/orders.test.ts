import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { withOrg } from '#/db/client.ts';
import { addProduct } from '#/test/fake-core.ts';
import { payableInvoices } from '#/test/fake-payments.ts';
import { coreStock, coreStockDoc, receiveInCore } from '#/test/fake-stock.ts';
import { inHouse } from '#/test/folio.ts';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';
import { JOB_TOKEN, runQueuedJobs, serveApi } from '#/test/jobs.ts';
import { paidIn, servedApp, websiteCaller, websiteKey } from '#/test/website.ts';

vi.mock('@erxes/plugin-sdk', async (original) => {
  const sdk = await original<typeof Sdk>();

  return {
    ...sdk,
    verifyCoreEvent: (authorization: string | undefined, body: string) =>
      authorization === 'Bearer event'
        ? Promise.resolve(sdk.DeliveredEvent.parse(JSON.parse(body)))
        : Promise.reject(new Error('invalid signature')),
    verifyCoreJob: async (authorization: string | undefined, body: string) => {
      if (authorization !== `Bearer ${JOB_TOKEN}`) throw new Error('invalid signature');

      return PluginJobDelivery.parse(JSON.parse(body));
    },
  };
});

serveApi();

const address = servedApp();
const call = websiteCaller(address);
const paidInCore = paidIn(address);

const Order = z.object({ id: z.string(), status: z.string() });

const BRANCH = 'branch-bar';

/** A hotel whose bar, at a core branch, holds 3 bottles of wine, sold at a table and to rooms. */
const bar = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client);

  const outlet = await client.outlet.create({
    propertyId: place.property.id,
    name: 'Bar',
    branchId: BRANCH,
  });

  const product = await addProduct(org, { name: 'Wine', kind: 'goods', price: 50_000_00 });
  const wine = await client.outlet.addItem({ outletId: outlet.id, productId: product.id });
  const [table] = await client.outlet.addTables({ outletId: outlet.id, names: ['5'] });

  receiveInCore(org, product.id, BRANCH, 3);

  return { org, client, place, outlet, product, wine, table: table?.id ?? '' };
};

const stockOf = (org: string, productId: string) => coreStock(org, productId, BRANCH);

describe('a guest’s table order', () => {
  it('holds its goods until paid, refuses what is not free, and sells them once paid', async () => {
    const { org, client, place, product, wine, table } = await bar();
    const key = await websiteKey(client, place.property.id);

    const order = (quantity: number, idempotencyKey: string) =>
      call(`/tables/${table}/orders`, key, {
        lines: [{ dishId: wine.id, quantity }],
        idempotencyKey,
      });

    const placed = Order.parse((await order(2, 'order-key-1')).body);

    expect(stockOf(org, product.id)).toEqual({ remainder: 3, soonOut: 2, unavailable: 0 });
    await expect(order(2, 'order-key-2')).resolves.toMatchObject({
      status: 409,
      body: { code: 'NO_STOCK' },
    });

    const [invoice] = payableInvoices(org);

    await paidInCore(org, invoice?.id ?? '');
    await runQueuedJobs(org);
    expect(coreStockDoc(org, 'guestOrder', placed.id)).toEqual([]);
    expect(stockOf(org, product.id)).toEqual({ remainder: 1, soonOut: 0, unavailable: 0 });
  });

  it('gives back what an order held once it lapses unpaid', async () => {
    const { org, client, place, product, wine, table } = await bar();
    const key = await websiteKey(client, place.property.id);

    await call(`/tables/${table}/orders`, key, {
      lines: [{ dishId: wine.id, quantity: 3 }],
      idempotencyKey: 'order-lapses',
    });
    expect(stockOf(org, product.id).soonOut).toBe(3);

    await withOrg(org, (tx) =>
      tx.execute(sql`update pms_guest_orders set expires_at = now() - interval '1 minute'`),
    );
    await runQueuedJobs(org);
    expect(stockOf(org, product.id)).toEqual({ remainder: 3, soonOut: 0, unavailable: 0 });
  });
});

describe('a room service order for goods', () => {
  it('holds them at its kitchen outlet while open, takes them when done, gives them back when cancelled', async () => {
    const { org, client, place, outlet, product } = await bar();

    const service = await client.service.create({
      propertyId: place.property.id,
      productId: product.id,
      kitchenOutletId: outlet.id,
    });

    const { reservationId } = await inHouse(client, place);
    const stay = { reservationId: reservationId ?? '', serviceId: service.id };

    const first = await client.serviceOrder.create({ ...stay, quantity: 2 });

    expect(stockOf(org, product.id)).toEqual({ remainder: 3, soonOut: 2, unavailable: 0 });
    await expect(client.serviceOrder.create({ ...stay, quantity: 2 })).rejects.toMatchObject({
      code: 'NO_STOCK',
    });

    for (const status of ['accepted', 'ready'] as const) {
      await client.kitchen.markRoomOrder({ outletId: outlet.id, id: first.id, status });
    }

    await client.serviceOrder.complete({ id: first.id });
    const second = await client.serviceOrder.create({ ...stay, quantity: 1 });

    await client.serviceOrder.cancel({ id: second.id, reason: 'Changed their mind' });
    await runQueuedJobs(org);
    expect(stockOf(org, product.id)).toEqual({ remainder: 1, soonOut: 0, unavailable: 0 });
  });

  it('refuses goods a service sells from no outlet', async () => {
    const { client, place, product } = await bar();

    const service = await client.service.create({
      propertyId: place.property.id,
      productId: product.id,
    });

    const { reservationId } = await inHouse(client, place);

    await expect(
      client.serviceOrder.create({ reservationId: reservationId ?? '', serviceId: service.id }),
    ).rejects.toMatchObject({ code: 'STOCK_OUTLET_REQUIRED' });
  });
});
