import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { ACCOUNTING_POST_JOB } from '#/core.ts';
import type * as CoreFixtures from '#/test/fake-core.ts';
import { addProduct } from '#/test/fake-core.ts';
import { receiveInCore } from '#/test/fake-stock.ts';
import { setup } from '#/test/folio.ts';
import { clientAs, daysFromNow, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';
import { JOB_TOKEN, runJob, runQueuedJobs, serveApi } from '#/test/jobs.ts';

const { token, send } = vi.hoisted(() => ({
  token: vi.fn<() => Promise<{ permissions: string[] }>>(),
  send: vi.fn<
    (orgId: string, plugin: string, path: string, init: RequestInit) => Promise<Response>
  >(),
}));

vi.mock('#/test/fake-core.ts', async (original) => {
  const helpers = await original<typeof CoreFixtures>();

  return {
    ...helpers,
    fakeCore: {
      ...helpers.fakeCore,
      forOrg: (org: string) => ({ ...helpers.fakeCore.forOrg(org), plugins: { callToken: token } }),
      fetchPlugin: send,
    },
  };
});

vi.mock('@erxes/plugin-sdk', async (original) => ({
  ...(await original<typeof Sdk>()),
  verifyCoreJob: async (authorization: string | undefined, body: string) => {
    if (authorization !== `Bearer ${JOB_TOKEN}`) throw new Error('invalid signature');

    return PluginJobDelivery.parse(JSON.parse(body));
  },
}));

serveApi();

const Body = z.object({
  docType: z.string(),
  docId: z.string(),
  operation: z.string(),
  version: z.int(),
  currency: z.string().optional(),
  date: z.string().optional(),
  parents: z.array(z.string()).optional(),
  lines: z
    .array(
      z.object({
        kind: z.string(),
        productId: z.string().nullable(),
        count: z.number(),
        unitPrice: z.number(),
        amount: z.number(),
        discount: z.number(),
        hasVat: z.boolean(),
        branchId: z.string().nullable().optional(),
        departmentId: z.string().nullable().optional(),
      }),
    )
    .optional(),
  payments: z.array(z.object({ type: z.string(), amount: z.number() })).optional(),
});

const bodyOf = (init: RequestInit) => Body.parse(JSON.parse(z.string().parse(init.body)));

const sent = () =>
  send.mock.calls.map(([orgId, plugin, path, init]) => ({ orgId, plugin, path, ...bodyOf(init) }));

beforeEach(() => {
  token.mockReset().mockResolvedValue({ permissions: ['accounting.posting.send'] });
  send.mockReset().mockImplementation(async (_org, _plugin, path, init) =>
    Response.json({
      ...bodyOf(init),
      source: 'pms',
      status: path.endsWith('/cancel') ? 'canceled' : 'posted',
    }),
  );
});

const deliver = async (org: string) => {
  expect(await runJob(org, ACCOUNTING_POST_JOB)).toBe(204);

  return (await runQueuedJobs(org)).filter((job) => job.name === ACCOUNTING_POST_JOB);
};

describe('Accounting and the stock PMS keeps in core', () => {
  it('sends only stocked products by id and includes the tax already in each sale', async () => {
    const { org, client, folio, place } = await setup();
    const goods = await addProduct(org, { name: 'Water', kind: 'goods' });
    const service = await addProduct(org, { name: 'Massage', kind: 'service' });

    const minibar = await client.outlet.create({
      propertyId: place.property.id,
      name: 'Minibar',
      branchId: 'branch-rooms',
    });

    await client.settings.update({
      propertyId: place.property.id,
      taxPercent: 10,
      taxIncluded: false,
    });
    await client.folio.addCharge({
      folioId: folio.id,
      productId: goods.id,
      outletId: minibar.id,
      unitPrice: 500,
    });
    await client.folio.addCharge({ folioId: folio.id, productId: service.id, unitPrice: 800 });
    await deliver(org);

    expect(sent()[0]?.lines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'service',
          productId: goods.id,
          amount: 5.5,
          hasVat: true,
        }),
        expect.objectContaining({ kind: 'service', productId: null, amount: 8.8, hasVat: true }),
      ]),
    );
  });

  it('sends the product of goods charged as a fee, so their cost is booked', async () => {
    const { org, client, folio, place } = await setup();
    const goods = await addProduct(org, { name: 'Water', kind: 'goods' });

    const minibar = await client.outlet.create({
      propertyId: place.property.id,
      name: 'Minibar',
      branchId: 'branch-rooms',
    });

    await client.folio.addCharge({
      folioId: folio.id,
      productId: goods.id,
      outletId: minibar.id,
      kind: 'fee',
      unitPrice: 500,
    });
    await deliver(org);

    expect(sent()[0]?.lines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'fee', productId: goods.id, branchId: 'branch-rooms' }),
      ]),
    );
  });

  it('posts goods at the place they left, as one pair, though their outlet moved since', async () => {
    const { org, client, folio, place } = await setup();
    const water = await addProduct(org, { name: 'Water', kind: 'goods' });
    const service = await addProduct(org, { name: 'Massage', kind: 'service' });
    const minibar = await client.outlet.create({ propertyId: place.property.id, name: 'Minibar' });

    await client.folio.addCharge({
      folioId: folio.id,
      productId: water.id,
      outletId: minibar.id,
      unitPrice: 500,
    });
    await client.outlet.update({ id: minibar.id, departmentId: 'dept-rooms' });
    await client.folio.addCharge({
      folioId: folio.id,
      productId: water.id,
      outletId: minibar.id,
      quantity: 2,
      unitPrice: 500,
    });
    await client.folio.addCharge({ folioId: folio.id, productId: service.id, unitPrice: 800 });

    // A bar's goods charged to the room post where the check line took them.
    const bar = await client.outlet.create({
      propertyId: place.property.id,
      name: 'Bar',
      branchId: 'b-bar',
      departmentId: 'dept-rooms',
    });

    const beer = await client.outlet.addItem({ outletId: bar.id, productId: water.id });
    const check = await client.check.open({ outletId: bar.id });

    receiveInCore(org, water.id, 'b-bar', 3, 'dept-rooms');
    await client.check.addLine({ checkId: check.id, itemId: beer.id, quantity: 3 });
    await client.check.chargeToRoom({ id: check.id, reservationId: folio.reservationId ?? '' });
    await deliver(org);

    const lines = sent().findLast((doc) => doc.operation === 'sales')?.lines ?? [];

    expect(lines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ count: 1, branchId: null, departmentId: null }),
        expect.objectContaining({ count: 2, branchId: null, departmentId: 'dept-rooms' }),
        expect.objectContaining({
          kind: 'restaurant',
          count: 3,
          branchId: 'b-bar',
          departmentId: 'dept-rooms',
        }),
      ]),
    );
    expect(lines.find((line) => line.productId === null)).not.toHaveProperty('branchId');
  });

  it('posts goods paid for at the till, with no stay, at the place they left', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const cola = await addProduct(org, { name: 'Cola', kind: 'goods', price: 3_000_00 });

    const bar = await client.outlet.create({
      propertyId: place.property.id,
      name: 'Bar',
      branchId: 'b-bar',
    });

    const item = await client.outlet.addItem({ outletId: bar.id, productId: cola.id });
    const check = await client.check.open({ outletId: bar.id });

    receiveInCore(org, cola.id, 'b-bar', 3);
    await client.check.addLine({ checkId: check.id, itemId: item.id, quantity: 2 });
    await client.check.pay({
      id: check.id,
      payments: [{ method: 'cash', amount: 6_000_00 }],
      idempotencyKey: 'cola-cash',
    });
    await deliver(org);

    expect(sent().findLast((doc) => doc.operation === 'sales')?.lines).toEqual([
      expect.objectContaining({
        kind: 'restaurant',
        productId: cola.id,
        count: 2,
        amount: 6_000,
        branchId: 'b-bar',
      }),
    ]);
    expect(sent().filter((doc) => doc.operation === 'advanceIn')).toEqual([
      expect.objectContaining({ payments: [{ type: 'cash', amount: 6_000 }] }),
    ]);
  });

  it('posts an imported day’s charges and later ones on the same voucher', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const date = daysFromNow(0);

    const imported = await client.reservation.import({
      ...stayOf(place, 0, 1),
      externalReference: 'older-booking',
      status: 'confirmed',
      totalAmount: NIGHT,
      createdAt: date,
      charges: [{ description: 'Breakfast', serviceDate: date, unitPrice: 1800, amount: 1800 }],
    });

    const { folio } = await client.reservation.get({ id: imported.id });

    await client.folio.addCharge({
      folioId: folio.id,
      kind: 'fee',
      description: 'Late check-out',
      unitPrice: 500,
    });
    await deliver(org);

    const days = sent().filter((doc) => doc.operation === 'sales');

    expect(days.map((doc) => doc.docId)).toEqual([`${folio.id}:${date}`]);
    expect(days[0]?.lines?.map((line) => line.amount).toSorted((a, b) => a - b)).toEqual([5, 18]);
  });
});
