import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { ACCOUNTING_POST_JOB } from '#/core.ts';
import type * as CoreFixtures from '#/test/fake-core.ts';
import { setup } from '#/test/folio.ts';
import { clientAs, newOrg, staffIn } from '#/test/helpers.ts';
import { setRate } from '#/test/fake-rates.ts';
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

const refuse = async () =>
  Response.json(
    { message: 'Input validation failed', data: { issues: [{ message: 'bad date' }] } },
    { status: 400 },
  );

/** A folio whose room night accounting answered 400 to. */
const refused = async () => {
  const { org, client, folio } = await setup();

  send.mockReset().mockImplementation(refuse);
  expect(await runJob(org, ACCOUNTING_POST_JOB)).toBe(204);
  await runQueuedJobs(org);

  return { org, client, folio };
};

describe('accounting.refused', () => {
  it('lists a refused posting with its reason, in its own organisation only', async () => {
    const { client, folio } = await refused();
    const { items } = await client.accounting.refused();

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ docType: 'folio_day', version: 1 });
    expect(items[0]?.docId).toContain(folio.id);
    expect(items[0]?.reason).toContain('bad date');
    expect(items[0]?.updatedAt).toBeInstanceOf(Date);
    expect(await clientAs(newOrg()).accounting.refused()).toEqual({ items: [] });
  });

  it('lists both postings of one cash payment with change', async () => {
    const { org, client, folio } = await setup();

    await client.settings.update({ propertyId: folio.propertyId, cashCurrencies: ['USD'] });
    setRate(org, 'USD', 3450);

    const payment = await client.payment.record({
      folioId: folio.id,
      method: 'cash',
      currency: 'USD',
      amount: 100,
      change: 145_000,
    });

    send.mockReset().mockImplementation(refuse);
    await runJob(org, ACCOUNTING_POST_JOB);
    await runQueuedJobs(org);

    const { items } = await client.accounting.refused();
    const rows = items.filter((item) => item.docId === payment.id);

    expect(rows.map((row) => row.operation).toSorted()).toEqual(['advanceIn', 'advanceOut']);
    expect(new Set(rows.map((row) => row.id)).size).toBe(2);
    expect(rows.map((row) => row.cancel)).toEqual([false, false]);
  });

  it('is refused to a member who works in one property only', async () => {
    const { org, folio } = await refused();

    const clerk = await staffIn(org, folio.propertyId);

    await expect(clerk.accounting.refused()).rejects.toMatchObject({ code: 'PROPERTY_ACCESS' });
  });

  it('is refused without the report permission', async () => {
    const { org } = await refused();

    await expect(clientAs(org, ['pms.property.view']).accounting.refused()).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
  });
});
