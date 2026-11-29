import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { CHANNEL_RECONCILE_JOB } from '#/core.ts';
import { connectedHotel } from '#/test/channels.ts';
import { failChannex, fakeChannex } from '#/test/fake-channex.ts';
import { integrationOf } from '#/test/fake-vault.ts';
import { clientAs, eventsOf, newOrg, stayOf } from '#/test/helpers.ts';
import { JOB_TOKEN, runJob, runQueuedJobs, serveApi } from '#/test/jobs.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();

  return {
    ...sdk,
    verifyCoreJob: async (authorization: string | undefined, body: string) => {
      if (authorization !== `Bearer ${JOB_TOKEN}`) throw new Error('invalid signature');

      return PluginJobDelivery.parse(JSON.parse(body));
    },
  };
});

fakeChannex();

serveApi();

afterEach(() => {
  vi.useRealTimers();
});

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

const setUp = async () => {
  const org = newOrg();
  const client = clientAs(org);

  return { org, client, ...(await connectedHotel(client, org)) };
};

const reconcile = async (org: string) => {
  expect(await runJob(org, CHANNEL_RECONCILE_JOB)).toBe(204);
};

describe('the reconcile job', () => {
  it('tells staff and core’s tile when a connection has failed for 30 minutes', async () => {
    const { org, client, key, place, connection } = await setUp();

    failChannex(key, 'POST /availability', 503);
    await client.reservation.create({ ...stayOf(place, 10, 12), confirm: true });
    await runQueuedJobs(org);

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 31 * MINUTE_MS);
    await reconcile(org);

    expect(integrationOf(org, 'channex')).toEqual({ state: 'attention', count: 0 });
    expect((await eventsOf(org)).filter(({ type }) => type === 'pms.channel.failing')).toEqual([
      expect.objectContaining({ entity_type: 'pms.channel', entity_id: connection.id }),
    ]);
  });

  it('pushes nothing for a connection still being mapped', async () => {
    const org = newOrg();
    const client = clientAs(org);

    await connectedHotel(client, org, { activate: false });
    await runQueuedJobs(org);
    await reconcile(org);

    expect(await runQueuedJobs(org)).toEqual([]);
  });
});

describe('a push a day after the last full one', () => {
  it('sends every night again, not only the ones that changed', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });

    // An hour into today: a day later the horizon has one new night at its end.
    const start = Math.floor(Date.now() / DAY_MS) * DAY_MS + 60 * MINUTE_MS;

    vi.setSystemTime(start);

    const { org, client, place, connection } = await setUp();

    const cellsSent = async () =>
      (await client.channel.messages({ id: connection.id, kind: 'availability' })).items[0]?.cells;

    vi.setSystemTime(start + DAY_MS - MINUTE_MS);
    await client.reservation.create({ ...stayOf(place, 10, 11), confirm: true });
    await runQueuedJobs(org);

    expect(await cellsSent()).toBe(2);

    vi.setSystemTime(start + DAY_MS);
    await client.reservation.create({ ...stayOf(place, 20, 21), confirm: true });
    await runQueuedJobs(org);

    expect(await cellsSent()).toBe(500);
  });
});
