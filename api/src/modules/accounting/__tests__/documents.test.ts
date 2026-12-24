import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { ACCOUNTING_BACKFILL_JOB, ACCOUNTING_POST_JOB } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { accountingPostings } from '#/db/schema/accounting.ts';
import { folioPayments } from '#/db/schema/folios.ts';
import type * as CoreFixtures from '#/test/fake-core.ts';
import { inHouse, setup } from '#/test/folio.ts';
import { clientAs, daysFromNow, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';
import { JOB_TOKEN, runJob, runQueuedJobs, serveApi } from '#/test/jobs.ts';

const { callToken, send } = vi.hoisted(() => ({
  callToken: async () => ({ permissions: ['accounting.posting.send'] }),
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
      forOrg: (org: string) => ({ ...helpers.fakeCore.forOrg(org), plugins: { callToken } }),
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
  date: z.string().optional(),
  lines: z
    .array(z.object({ kind: z.string(), hasVat: z.boolean(), hasCtax: z.boolean() }))
    .optional(),
});

const bodyOf = (init: RequestInit) =>
  z.looseObject({}).parse(JSON.parse(z.string().parse(init.body)));

const sent = () => send.mock.calls.map((call) => Body.parse(bodyOf(call[3])));

beforeEach(() => {
  send
    .mockReset()
    .mockImplementation(async (_org, _plugin, _path, init) =>
      Response.json({ ...bodyOf(init), source: 'pms', status: 'posted' }),
    );
});

afterEach(() => {
  vi.useRealTimers();
});

const deliver = async (org: string) => {
  expect(await runJob(org, ACCOUNTING_POST_JOB)).toBe(204);
  await runQueuedJobs(org);
};

const refundDates = () =>
  sent()
    .filter((doc) => doc.docType === 'folio_refund')
    .map((doc) => doc.date?.slice(0, 10));

describe('taxes and dates of PMS postings', () => {
  it('puts city tax on room lines only and VAT on every taxed line', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    await client.settings.update({
      propertyId: place.property.id,
      taxPercent: 10,
      taxIncluded: false,
    });
    const folio = await inHouse(client, place);
    await client.folio.adjust({ folioId: folio.id, description: 'Minibar missed', amount: 5000 });
    await deliver(org);

    const lines = sent().flatMap((doc) => doc.lines ?? []);
    expect(lines).toHaveLength(2);
    expect(lines).toEqual(
      expect.arrayContaining([
        { kind: 'room', hasVat: true, hasCtax: true },
        { kind: 'adjustment', hasVat: true, hasCtax: false },
      ]),
    );
  });

  it('dates a refund by the refund, not by a later change to the payment', async () => {
    const { org, client, folio } = await setup();
    const payment = await client.payment.record({ folioId: folio.id, method: 'cash', amount: 500 });
    await client.payment.refundRecorded({ paymentId: payment.id, amount: 100, reason: 'Excess' });

    // No procedure ages a payment or queues it again, so the database is written directly.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 3 * 86_400_000);
    await withOrg(org, async (tx) => {
      await tx.update(folioPayments).set({ reference: 'slip 12' });
      await tx.delete(accountingPostings);
    });
    vi.useRealTimers();

    expect(await runJob(org, ACCOUNTING_BACKFILL_JOB)).toBe(204);
    await deliver(org);
    expect(refundDates()).toEqual([new Date().toISOString().slice(0, 10)]);
  });

  it('dates an imported refund by the day the old system took the payment', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const paidAt = daysFromNow(-3);
    await client.reservation.import({
      ...stayOf(place, 1, 2),
      externalReference: 'refunded-booking',
      status: 'confirmed',
      totalAmount: NIGHT,
      createdAt: paidAt,
      payments: [
        { method: 'cash', externalId: 'receipt', paidAt, amount: 1800, status: 'refunded' },
      ],
    });
    await deliver(org);
    expect(refundDates()).toEqual([paidAt]);
  });
});
