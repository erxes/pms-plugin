import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { ACCOUNTING_BACKFILL_JOB, ACCOUNTING_POST_JOB } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { accountingPostings } from '#/db/schema/accounting.ts';
import type * as CoreFixtures from '#/test/fake-core.ts';
import { addProduct } from '#/test/fake-core.ts';
import { setRate } from '#/test/fake-rates.ts';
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

describe('PMS folios sent to Accounting', () => {
  it('sends only after approval, in major units, booked on the service day, and cancels a voided day', async () => {
    const { org, client, folio, place } = await setup();
    const day = daysFromNow(2);

    const fee = await client.folio.addCharge({
      folioId: folio.id,
      kind: 'fee',
      serviceDate: day,
      description: 'Laundry',
      unitPrice: 1200,
      quantity: 1.5,
    });

    await client.folio.adjust({
      folioId: folio.id,
      kind: 'discount',
      description: 'Guest discount',
      amount: 245,
    });

    token.mockRejectedValueOnce(
      Object.assign(new Error('not approved'), { code: 'READ_NOT_APPROVED' }),
    );
    expect(await deliver(org)).toEqual([]);
    expect(await deliver(newOrg())).toEqual([]);
    expect(send).not.toHaveBeenCalled();

    expect(await deliver(org)).toHaveLength(2);
    const docs = sent();
    const dayId = `${folio.id}:${day}`;
    expect(docs.find((doc) => doc.docId === dayId)).toMatchObject({
      orgId: org,
      plugin: 'accounting',
      path: '/v1/postings/upsert',
      docType: 'folio_day',
      operation: 'sales',
      version: 1,
      currency: 'MNT',
      date: `${day}T00:00:00.000Z`,
      parents: [place.property.id, folio.reservationId, folio.id],
      lines: [{ kind: 'fee', count: 1.5, unitPrice: 12, amount: 18 }],
    });
    expect(docs.find((doc) => doc.docId !== dayId)?.lines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'room', amount: NIGHT / 100, productId: null }),
        expect.objectContaining({ kind: 'discount', unitPrice: 0, discount: 2.45, amount: -2.45 }),
      ]),
    );

    await client.folio.voidItem({ itemId: fee.id, reason: 'Entered twice' });
    await deliver(org);
    expect(sent().at(-1)).toMatchObject({ path: '/v1/postings/cancel', docId: dayId, version: 2 });
    expect(await deliver(org)).toEqual([]);
  });

  it('sends only stocked products by id and includes the tax already in each sale', async () => {
    const { org, client, folio, place } = await setup();
    const goods = await addProduct(org, { name: 'Water', kind: 'goods' });
    const service = await addProduct(org, { name: 'Massage', kind: 'service' });

    await client.settings.update({
      propertyId: place.property.id,
      taxPercent: 10,
      taxIncluded: false,
    });
    await client.folio.addCharge({ folioId: folio.id, productId: goods.id, unitPrice: 500 });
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

  it('keeps each partial refund and reverses a cancelled receipt; retries send only outstanding versions', async () => {
    const { org, client, folio } = await setup();
    const pay = await client.payment.record({ folioId: folio.id, method: 'cash', amount: 1350 });
    await client.payment.refundRecorded({ paymentId: pay.id, amount: 150, reason: 'Excess' });
    await client.payment.refundRecorded({ paymentId: pay.id, amount: 200, reason: 'Returned' });
    const other = await client.payment.record({ folioId: folio.id, method: 'card', amount: 1850 });

    send.mockResolvedValueOnce(new Response(null, { status: 503 }));
    expect(await deliver(org)).toContainEqual({ name: ACCOUNTING_POST_JOB, status: 500 });
    expect(await deliver(org)).toEqual([]);
    await runQueuedJobs(org, true);
    expect(await deliver(org)).toEqual([]);

    expect(sent()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          docId: pay.id,
          operation: 'advanceIn',
          payments: [{ type: 'cash', amount: 13.5 }],
        }),
        expect.objectContaining({
          docId: `${pay.id}:150`,
          operation: 'advanceOut',
          payments: [{ type: 'cash', amount: 1.5 }],
        }),
        expect.objectContaining({
          docId: `${pay.id}:350`,
          operation: 'advanceOut',
          payments: [{ type: 'cash', amount: 2 }],
        }),
      ]),
    );
    await client.payment.cancelRecorded({ paymentId: other.id, reason: 'Wrong card' });
    await deliver(org);
    expect(sent().at(-1)).toMatchObject({
      docId: other.id,
      path: '/v1/postings/cancel',
      operation: 'advanceIn',
      version: 2,
    });
  });

  it('sends foreign cash in its currency, the change back in ours, and refunds in dollars', async () => {
    const { org, client, folio } = await setup();

    await client.settings.update({ propertyId: folio.propertyId, cashCurrencies: ['USD'] });
    setRate(org, 'USD', 3450);

    const pay = await client.payment.record({
      folioId: folio.id,
      method: 'cash',
      currency: 'USD',
      amount: 100,
      change: 145_000,
    });

    await client.payment.refundRecorded({ paymentId: pay.id, amount: 50, reason: 'Excess' });
    await deliver(org);

    expect(sent()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          docId: pay.id,
          operation: 'advanceIn',
          currency: 'USD',
          payments: [{ type: 'cash', amount: 1 }],
        }),
        expect.objectContaining({
          docId: pay.id,
          operation: 'advanceOut',
          currency: 'MNT',
          payments: [{ type: 'cash', amount: 1450 }],
        }),
        expect.objectContaining({
          docId: `${pay.id}:50`,
          operation: 'advanceOut',
          currency: 'USD',
          payments: [{ type: 'cash', amount: 0.5 }],
        }),
      ]),
    );

    // A later payment on the folio sends only itself, not the dollars and change again.
    const before = sent().length;
    const card = await client.payment.record({ folioId: folio.id, method: 'card', amount: 1000 });
    await deliver(org);

    expect(
      sent()
        .slice(before)
        .map((doc) => doc.docId),
    ).toEqual([card.id]);
  });

  it('backfills the folios that predate Accounting, once', async () => {
    const { org, folio } = await setup();

    // A folio from before the plugin recorded outgoing documents.
    await withOrg(org, (tx) => tx.delete(accountingPostings));
    expect(await deliver(org)).toEqual([]);
    expect(await runJob(org, ACCOUNTING_BACKFILL_JOB)).toBe(204);
    await deliver(org);
    expect(sent()).toEqual([
      expect.objectContaining({ docId: `${folio.id}:${daysFromNow(0)}`, version: 1 }),
    ]);
    await runJob(org, ACCOUNTING_BACKFILL_JOB);
    expect(await deliver(org)).toEqual([]);
  });

  it('reverses the sale and payment in Accounting when their import is undone', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const date = daysFromNow(0);
    await client.reservation.import({
      ...stayOf(place, 1, 2),
      externalReference: 'older-booking',
      status: 'confirmed',
      totalAmount: NIGHT,
      createdAt: date,
      charges: [{ description: 'Breakfast', serviceDate: date, unitPrice: 1800, amount: 1800 }],
      payments: [{ method: 'cash', externalId: 'receipt', paidAt: date, amount: 1800 }],
    });
    await deliver(org);
    const posted = sent();
    expect(posted.map((doc) => doc.operation).toSorted()).toEqual(['advanceIn', 'sales']);
    await client.property.removeImported({ id: place.property.id });
    send.mockClear();
    await deliver(org);
    expect(sent()).toHaveLength(posted.length);

    for (const { docId, version } of posted) {
      expect(sent()).toContainEqual(
        expect.objectContaining({ docId, path: '/v1/postings/cancel', version: version + 1 }),
      );
    }

    expect(await deliver(org)).toEqual([]);
  });
});
