import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { ACCOUNTING_POST_JOB } from '#/core.ts';
import type * as CoreFixtures from '#/test/fake-core.ts';
import { addProduct } from '#/test/fake-core.ts';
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
  keepsStock: z.literal(true).optional(),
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

    // PMS takes the water from the minibar's stock in core itself, so Accounting moves none.
    expect(sent()[0]?.keepsStock).toBe(true);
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

  it('keeps an imported day’s voucher, whose goods Accounting moves, and posts later sales apart', async () => {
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

    const days = sent()
      .filter((doc) => doc.operation === 'sales')
      .toSorted((a, b) => a.docId.localeCompare(b.docId));

    const [before, kept] = days;

    expect(days.map((doc) => doc.docId)).toEqual([
      `${folio.id}:${date}`,
      `${folio.id}:${date}:kept`,
    ]);
    expect(before).not.toHaveProperty('keepsStock');
    expect(before?.lines?.map((line) => line.amount)).not.toContain(5);
    expect(kept).toMatchObject({
      keepsStock: true,
      lines: [expect.objectContaining({ amount: 5 })],
    });
  });
});
