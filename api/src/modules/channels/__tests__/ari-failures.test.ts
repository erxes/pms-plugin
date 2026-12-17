import { inOrder } from '#/lib/sequence.ts';
import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { core } from '#/core.ts';
import { db, withOrg } from '#/db/client.ts';
import { channelAccounts } from '#/db/schema/channels.ts';
import { connectedHotel } from '#/test/channels.ts';
import { channexOf, failChannex, fakeChannex } from '#/test/fake-channex.ts';
import { integrationOf } from '#/test/fake-vault.ts';
import { clientAs, daysFromNow, eventsOf, newOrg, stayOf } from '#/test/helpers.ts';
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

const setUp = async () => {
  const org = newOrg();
  const client = clientAs(org);

  return { org, client, ...(await connectedHotel(client, org)) };
};

const lastMessage = async (
  hotel: Awaited<ReturnType<typeof setUp>>,
  kind: 'availability' | 'restrictions',
) => (await hotel.client.channel.messages({ id: hotel.connection.id, kind })).items[0];

describe('a price push that fails', () => {
  it('keeps the error, logs what it tried and sends the prices on the next try', async () => {
    const hotel = await setUp();
    const { org, client, key, place, connection } = hotel;

    failChannex(key, 'POST /restrictions', 503);
    await client.rate.create({
      ratePlanId: place.plan.id,
      roomTypeId: place.roomType.id,
      dateFrom: daysFromNow(4),
      dateTo: daysFromNow(4),
      amount: 140_000,
    });
    await runQueuedJobs(org);

    const erring = await client.channel.get({ id: connection.id });

    expect(erring.status).toBe('active');
    expect(erring.errorSince).toBeInstanceOf(Date);
    expect(erring.lastError).toContain('503');
    expect(await lastMessage(hotel, 'restrictions')).toMatchObject({
      result: 'retry',
      httpStatus: 503,
      payload: {
        runs: [expect.objectContaining({ from: daysFromNow(4), to: daysFromNow(4) })],
        refusals: [],
      },
    });

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 31000);
    await runQueuedJobs(org);

    expect(channexOf(key).restrictions.at(-1)).toEqual([
      expect.objectContaining({ date_from: daysFromNow(4), rate: '1400.00' }),
    ]);
    await expect(client.channel.get({ id: connection.id })).resolves.toMatchObject({
      errorSince: null,
    });
  });
});

describe('a push Channex refuses', () => {
  it('is not tried again', async () => {
    const hotel = await setUp();
    const { org, client, key, place, connection } = hotel;

    failChannex(key, 'POST /availability', 400);
    await client.reservation.create({ ...stayOf(place, 3, 4), confirm: true });
    await runQueuedJobs(org);

    expect(await runQueuedJobs(org)).toEqual([]);
    const refused = await client.channel.get({ id: connection.id });

    expect(refused.status).toBe('active');
    expect(refused.lastError).toContain('400');
    expect(await lastMessage(hotel, 'availability')).toMatchObject({ result: 'refused' });
  });
});

/** The id of the vault secret the organisation's account names. */
const secretOf = (orgId: string) =>
  withOrg(orgId, async (tx) => {
    const [row] = await tx.select({ secretId: channelAccounts.secretId }).from(channelAccounts);

    return row?.secretId ?? '';
  });

describe('a key the vault lost', () => {
  it('turns the connection failing and tells staff, and the nightly pull skips it', async () => {
    const { org, client, connection, place } = await setUp();

    await core.forOrg(org).secrets.remove({ id: await secretOf(org) });
    await client.channel.sync({ id: connection.id });

    expect(await runQueuedJobs(org)).toEqual([{ name: 'channel_push', status: 204 }]);
    await expect(client.channel.get({ id: connection.id })).resolves.toMatchObject({
      status: 'failing',
      lastError: 'The channel manager’s API key is gone: save it again',
    });
    expect((await eventsOf(org)).filter(({ type }) => type === 'pms.channel.failing')).toEqual([
      expect.objectContaining({
        entity_type: 'pms.channel',
        entity_id: connection.id,
        summary: `${place.property.name}: the channel manager refused PMS's key`,
      }),
    ]);
    expect(await runJob(org, 'channel_reconcile')).toBe(204);
  });
});

describe('a connection that failed', () => {
  it('is reported connected again after its next good push', async () => {
    const { org, client, key, connection } = await setUp();

    failChannex(key, 'POST /availability', 401);
    await client.channel.sync({ id: connection.id });
    await runQueuedJobs(org);

    expect(integrationOf(org, 'channex')).toEqual({ state: 'attention', count: 0 });

    await client.channel.sync({ id: connection.id });
    await runQueuedJobs(org);

    await expect(client.channel.get({ id: connection.id })).resolves.toMatchObject({
      status: 'active',
    });
    expect(integrationOf(org, 'channex')).toEqual({ state: 'connected', count: 1 });
  });
});

describe('a push job', () => {
  it('does nothing for a connection that is gone', async () => {
    const org = newOrg();

    await db.execute(
      sql`select core_enqueue_job(${org}, 'channel_push', ${JSON.stringify({ connectionId: 'gone' })}::jsonb)`,
    );

    expect(await runQueuedJobs(org)).toEqual([{ name: 'channel_push', status: 204 }]);
  });

  it('is not queued by a change that leaves the nights as they were', async () => {
    const { org, client, place } = await setUp();

    await client.housekeeping.create({ roomId: place.rooms[0]?.id ?? '' });

    expect(await runQueuedJobs(org)).toEqual([]);
  });
});

it('stops after ten failed sends, shows the failure and lets a member restart sync', async () => {
  const { org, client, key, connection } = await setUp();
  const id = connection.id;
  await client.channel.sync({ id });
  vi.useFakeTimers({ toFake: ['Date'] });
  await inOrder(Array.from({ length: 10 }), async (_, index) => {
    vi.setSystemTime(Date.now() + 901000);
    failChannex(key, 'POST /restrictions', 503);
    await runQueuedJobs(org);
    const log = await client.channel.messages({ id, failed: true });
    expect(log.items).toHaveLength(index + 1);
    expect(log.items[0]?.result).toBe(index === 9 ? 'dead' : 'retry');
  });
  const failed = await client.channel.messages({ id, failed: true });
  expect(failed.items[0]).toMatchObject({ kind: 'restrictions', result: 'dead' });
  expect((await client.channel.get({ id })).status).toBe('failing');
  await expect(runQueuedJobs(org)).resolves.toEqual([{ name: 'notify', status: 204 }]);
  await client.channel.sync({ id });
  await runQueuedJobs(org);
  expect((await client.channel.get({ id })).status).toBe('active');
});

it('alerts staff without resuming sales when closeout retries run out', async () => {
  const { org, client, key, connection } = await setUp();
  const id = connection.id;
  await client.channel.pause({ id });
  vi.useFakeTimers({ toFake: ['Date'] });
  await inOrder(Array.from({ length: 10 }), async () => {
    vi.setSystemTime(Date.now() + 901000);
    failChannex(key, 'POST /availability', 503);
    await runQueuedJobs(org);
  });
  expect((await client.channel.get({ id })).status).toBe('paused');
  expect(integrationOf(org, 'channex')).toEqual({ state: 'attention', count: 0 });
  expect(
    (await eventsOf(org)).filter((event) => event.type === 'pms.channel.failing'),
  ).toHaveLength(1);
  await client.channel.sync({ id });
  await runQueuedJobs(org);
  expect((await client.channel.get({ id })).status).toBe('paused');
  expect(integrationOf(org, 'channex')).toEqual({ state: 'ready', count: null });
});
