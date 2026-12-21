import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { accountingPostings } from '#/db/schema/accounting.ts';
import { checkLines } from '#/db/schema/checks.ts';
import { serviceOrders } from '#/db/schema/services.ts';
import { addProduct } from '#/test/fake-core.ts';
import {
  coreStock,
  coreStockDoc,
  dropStockDoc,
  receiveInCore,
  setStockDown,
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

const BRANCH = 'branch-bar';
const noPlace = { branchId: null, departmentId: null };

/** A hotel's bar with 10 beers, at a core branch unless `named` is false: then at no place yet. */
const bar = async ({ named = true } = {}) => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client);

  const outlet = await client.outlet.create({
    propertyId: place.property.id,
    name: 'Bar',
    ...(named ? { branchId: BRANCH } : {}),
  });

  const product = await addProduct(org, { name: 'Beer', kind: 'goods', price: 8_000_00 });
  const beer = await client.outlet.addItem({ outletId: outlet.id, productId: product.id });

  receiveInCore(org, product.id, named ? BRANCH : null, 10);

  /** What the branch and the empty place hold. */
  const held = () => [
    coreStock(org, product.id, BRANCH).remainder,
    coreStock(org, product.id).remainder,
  ];

  return { org, client, place, outlet, product, beer, held };
};

/** A check of two beers open since before PMS kept stock in core: no place, nothing sent. */
const openedBefore = async (s: Awaited<ReturnType<typeof bar>>) => {
  const check = await s.client.check.open({ outletId: s.outlet.id });

  const line = await s.client.check.addLine({
    checkId: check.id,
    itemId: s.beer.id,
    quantity: 2,
  });

  await runQueuedJobs(s.org);
  dropStockDoc(s.org, 'check', check.id);
  await withOrg(s.org, (tx) =>
    tx.update(checkLines).set(noPlace).where(eq(checkLines.checkId, check.id)),
  );

  return { id: check.id, lineId: line.id };
};

describe('a check open since before PMS kept stock in core', () => {
  it('takes its goods from its outlet’s place when it closes, and posts them there', async () => {
    const s = await bar();
    const check = await openedBefore(s);
    const folio = await inHouse(s.client, s.place);

    await s.client.check.chargeToRoom({ id: check.id, reservationId: folio.reservationId ?? '' });
    await runQueuedJobs(s.org);
    expect(s.held()).toEqual([8, 0]);

    const postings = await withOrg(s.org, (tx) =>
      tx.select().from(accountingPostings).where(eq(accountingPostings.folioId, folio.id)),
    );

    expect(
      postings
        .flatMap(({ document }) => document?.lines ?? [])
        .filter((line) => line.kind === 'restaurant'),
    ).toEqual([expect.objectContaining({ count: 2, branchId: BRANCH, departmentId: null })]);

    // Sent again, at the place it has now, though the bar moved since.
    await s.client.outlet.update({ id: s.outlet.id, branchId: 'branch-new' });
    await runQueuedJobs(s.org, true);
    expect(s.held()).toEqual([8, 0]);
  });

  it('takes one more from the outlet’s place, and gives all back when voided', async () => {
    const s = await bar();
    const check = await openedBefore(s);

    await s.client.check.addLine({ checkId: check.id, itemId: s.beer.id });
    expect(s.held()).toEqual([7, 0]);
    await s.client.check.void({ id: check.id, reason: 'Left' });
    await runQueuedJobs(s.org);
    expect(s.held()).toEqual([10, 0]);
  });

  it('splits at the outlet’s place, and catches up when core was away', async () => {
    const s = await bar();
    const check = await openedBefore(s);

    setStockDown(s.org, true);

    const other = await s.client.check.split({
      id: check.id,
      lines: [{ id: check.lineId, quantity: 1 }],
    });

    await s.client.check.bill({ id: other.id });
    await runQueuedJobs(s.org);
    setStockDown(s.org, false);
    await runQueuedJobs(s.org, true);
    expect(coreStockDoc(s.org, 'check', other.id)).toEqual([
      { productId: s.product.id, branchId: BRANCH, count: -1 },
    ]);
    expect(s.held()).toEqual([8, 0]);
  });
});

describe('goods sent from the empty place before their outlet had one', () => {
  it('stay where they left, through a split and the close', async () => {
    const s = await bar({ named: false });
    const check = await s.client.check.open({ outletId: s.outlet.id });

    const line = await s.client.check.addLine({
      checkId: check.id,
      itemId: s.beer.id,
      quantity: 3,
    });

    await runQueuedJobs(s.org);
    await s.client.outlet.update({ id: s.outlet.id, branchId: BRANCH });
    receiveInCore(s.org, s.product.id, BRANCH, 5);

    const other = await s.client.check.split({
      id: check.id,
      lines: [{ id: line.id, quantity: 1 }],
    });

    await runQueuedJobs(s.org);
    await s.client.check.bill({ id: check.id });
    await s.client.check.bill({ id: other.id });
    await runQueuedJobs(s.org);
    expect(s.held()).toEqual([5, 7]);
  });
});

describe('a service order open since before PMS kept stock in core', () => {
  it('takes its goods from its kitchen outlet’s place when done', async () => {
    const s = await bar();
    const { propertyId } = s.outlet;

    const service = await s.client.service.create({
      propertyId,
      productId: s.product.id,
      kitchenOutletId: s.outlet.id,
    });

    const folio = await inHouse(s.client, s.place);

    const order = await s.client.serviceOrder.create({
      reservationId: folio.reservationId ?? '',
      serviceId: service.id,
      quantity: 2,
    });

    await runQueuedJobs(s.org);
    dropStockDoc(s.org, 'serviceOrder', order.id);
    await withOrg(s.org, (tx) =>
      tx.update(serviceOrders).set(noPlace).where(eq(serviceOrders.id, order.id)),
    );

    for (const status of ['accepted', 'ready'] as const) {
      await s.client.kitchen.markRoomOrder({ outletId: s.outlet.id, id: order.id, status });
    }

    await s.client.serviceOrder.complete({ id: order.id });
    await runQueuedJobs(s.org);
    expect(s.held()).toEqual([8, 0]);
  });
});
