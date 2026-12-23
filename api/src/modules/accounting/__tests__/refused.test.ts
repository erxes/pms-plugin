import { PluginJobDelivery } from '@erxes/core-contract';
import { PluginCallError } from '@erxes/plugin-sdk';
import type * as Sdk from '@erxes/plugin-sdk';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { ACCOUNTING_POST_JOB } from '#/core.ts';
import type * as CoreFixtures from '#/test/fake-core.ts';
import { setup } from '#/test/folio.ts';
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

const Body = z.looseObject({ docId: z.string(), version: z.int() });

const bodyOf = (init: RequestInit) => Body.parse(JSON.parse(z.string().parse(init.body)));

const accept = async (_org: string, _plugin: string, path: string, init: RequestInit) =>
  Response.json({
    ...bodyOf(init),
    source: 'pms',
    status: path.endsWith('/cancel') ? 'canceled' : 'posted',
  });

beforeEach(() => {
  send.mockReset().mockImplementation(accept);
});

const deliver = async (org: string) => {
  expect(await runJob(org, ACCOUNTING_POST_JOB)).toBe(204);

  return (await runQueuedJobs(org)).filter((job) => job.name === ACCOUNTING_POST_JOB);
};

/** A folio with its room night already in accounting, and a cash payment waiting to go. */
const paid = async () => {
  const { org, client, folio } = await setup();
  await deliver(org);
  send.mockClear();
  const payment = await client.payment.record({ folioId: folio.id, method: 'cash', amount: 100 });

  return { org, client, payment };
};

const done = [{ name: ACCOUNTING_POST_JOB, status: 204 }];

describe('PMS postings Accounting does not take', () => {
  it('marks a 400 refusal once and does not send it again until the document changes', async () => {
    const { org, client, payment } = await paid();

    send.mockImplementation(async () =>
      Response.json(
        { message: 'Input validation failed', data: { issues: [{ message: 'bad date' }] } },
        { status: 400 },
      ),
    );
    expect(await deliver(org)).toEqual(done);
    expect(await deliver(org)).toEqual([]);
    await runQueuedJobs(org, true);
    expect(await deliver(org)).toEqual([]);
    expect(send).toHaveBeenCalledTimes(1);

    send.mockClear().mockImplementation(accept);
    await client.payment.cancelRecorded({ paymentId: payment.id, reason: 'Typo' });
    await deliver(org);
    expect(send.mock.calls.map((call) => bodyOf(call[3]))).toEqual([
      expect.objectContaining({ docId: payment.id, version: 2 }),
    ]);
  });

  it.each(['PLUGIN_NOT_INSTALLED', 'READ_NOT_APPROVED', 'NOT_IN_PLAN', 'PLUGIN_UNREACHABLE'])(
    'waits without retrying when the call fails with %s during delivery',
    async (code) => {
      const { org } = await paid();

      send.mockRejectedValueOnce(new PluginCallError(403, code, 'refused'));
      expect(await deliver(org)).toEqual(done);
      expect(await deliver(org)).toEqual(done);
      expect(send).toHaveBeenCalledTimes(2);
    },
  );
});
