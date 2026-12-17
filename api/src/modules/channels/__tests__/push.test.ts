import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { connectedHotel } from '#/test/channels.ts';
import { channexOf, failChannex, fakeChannex, revokeChannexKey } from '#/test/fake-channex.ts';
import { integrationOf } from '#/test/fake-vault.ts';
import { clientAs, daysFromNow, eventsOf, newOrg, stayOf } from '#/test/helpers.ts';
import { JOB_TOKEN, runQueuedJobs, serveApi } from '#/test/jobs.ts';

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

const LAST = daysFromNow(499);

const setUp = async () => {
  const org = newOrg();
  const client = clientAs(org);

  return { org, client, ...(await connectedHotel(client, org)) };
};

const rates = (from: string, to: string, fields: Record<string, unknown> = {}): unknown =>
  expect.objectContaining({ date_from: from, date_to: to, ...fields });

describe('pushing availability and rates', () => {
  it('sends every night first, then only the nights that changed', async () => {
    const { org, client, key, place, roomTypeId, ratePlanId, connection } = await setUp();
    const sent = channexOf(key);

    expect(sent.availability).toEqual([
      [
        {
          property_id: connection.externalId,
          room_type_id: roomTypeId,
          date_from: daysFromNow(0),
          date_to: LAST,
          availability: 2,
        },
      ],
    ]);
    expect(sent.restrictions).toEqual([
      [
        {
          property_id: connection.externalId,
          rate_plan_id: ratePlanId,
          date_from: daysFromNow(0),
          date_to: LAST,
          rate: '1000.00',
          stop_sell: false,
          closed_to_arrival: false,
          closed_to_departure: false,
          min_stay_arrival: 1,
          max_stay: 0,
        },
      ],
    ]);

    await client.rate.create({
      roomTypeId: place.roomType.id,
      ratePlanId: place.plan.id,
      dateFrom: daysFromNow(10),
      dateTo: daysFromNow(12),
      amount: 150_000,
    });
    await runQueuedJobs(org);

    expect(sent.restrictions.slice(1)).toEqual([
      [
        {
          property_id: connection.externalId,
          rate_plan_id: ratePlanId,
          date_from: daysFromNow(10),
          date_to: daysFromNow(12),
          rate: '1500.00',
        },
      ],
    ]);
    expect(sent.availability).toHaveLength(1);

    await client.reservation.create({ ...stayOf(place, 20, 22), confirm: true });
    await runQueuedJobs(org);

    expect(sent.availability.slice(1)).toEqual([
      [rates(daysFromNow(20), daysFromNow(21), { availability: 1 })],
    ]);
    expect(sent.restrictions).toHaveLength(2);

    const { items } = await client.channel.messages({ id: connection.id, kind: 'availability' });

    expect(items.map(({ result, summary }) => ({ result, summary }))).toEqual([
      { result: 'ok', summary: '2 nights in 1 runs' },
      { result: 'ok', summary: '500 nights in 1 runs' },
    ]);
    expect(items.every(({ externalId }) => typeof externalId === 'string')).toBe(true);
  });

  it('closes every night while paused and opens them again on activation', async () => {
    const { org, client, key, connection } = await setUp();
    const sent = channexOf(key);

    await client.channel.pause({ id: connection.id });
    await runQueuedJobs(org);

    expect(sent.availability.at(-1)).toEqual([rates(daysFromNow(0), LAST, { availability: 0 })]);

    expect(sent.restrictions).toHaveLength(1);

    await client.channel.activate({ id: connection.id });
    await runQueuedJobs(org);

    expect(sent.availability.at(-1)).toEqual([rates(daysFromNow(0), LAST, { availability: 2 })]);
    expect(sent.restrictions.at(-1)).toEqual([rates(daysFromNow(0), LAST, { rate: '1000.00' })]);
  });

  it('stops sale on the OTAs only for a channel restriction', async () => {
    const { org, client, key, place, connection, ratePlanId } = await setUp();

    await client.restriction.create({
      propertyId: place.property.id,
      ratePlanId: place.plan.id,
      appliesTo: 'channels',
      dateFrom: daysFromNow(5),
      dateTo: daysFromNow(5),
      stopSell: true,
      closedToArrival: false,
      closedToDeparture: false,
    });
    await runQueuedJobs(org);

    expect(channexOf(key).restrictions.at(-1)).toEqual([
      {
        property_id: connection.externalId,
        rate_plan_id: ratePlanId,
        date_from: daysFromNow(5),
        date_to: daysFromNow(5),
        stop_sell: true,
      },
    ]);

    const { items } = await client.availability.search(stayOf(place, 5, 6));

    expect(items[0]?.offers).toEqual([
      expect.objectContaining({ ratePlanId: place.plan.id, unavailable: null }),
    ]);
  });
});

describe('a push that fails', () => {
  it('is tried again after Channex’s Retry-After, with one log entry per try', async () => {
    const { org, client, key, place, connection } = await setUp();

    failChannex(key, 'POST /availability', 429, 30);
    await client.reservation.create({ ...stayOf(place, 3, 4), confirm: true });
    await runQueuedJobs(org);

    const retrying = await client.channel.get({ id: connection.id });

    expect(retrying.status).toBe('active');
    expect(retrying.errorSince).toBeInstanceOf(Date);
    expect(retrying.lastError).toContain('429');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 31000);

    await runQueuedJobs(org);

    expect(channexOf(key).availability.at(-1)).toEqual([
      rates(daysFromNow(3), daysFromNow(3), { availability: 1 }),
    ]);
    await expect(client.channel.get({ id: connection.id })).resolves.toMatchObject({
      errorSince: null,
      lastError: null,
    });

    const { items } = await client.channel.messages({ id: connection.id, kind: 'availability' });

    expect(items.map(({ result, httpStatus }) => ({ result, httpStatus }))).toEqual([
      { result: 'ok', httpStatus: 200 },
      { result: 'retry', httpStatus: 429 },
      { result: 'ok', httpStatus: 200 },
    ]);
    expect(items[1]?.externalId).toBeNull();
  });

  it('turns the connection failing and tells staff when Channex refuses the key', async () => {
    const { org, client, key, connection } = await setUp();

    revokeChannexKey(key);
    await client.channel.sync({ id: connection.id });
    await runQueuedJobs(org);

    await expect(client.channel.get({ id: connection.id })).resolves.toMatchObject({
      status: 'failing',
    });
    expect((await eventsOf(org)).map(({ type }) => type)).toContain('pms.channel.failing');
    expect(integrationOf(org, 'channex')).toEqual({ state: 'attention', count: 0 });
  });
});

it('keeps the channel paused after a rejected closeout and sends zero on manual sync', async () => {
  const { org, client, key, connection } = await setUp();
  const id = connection.id;
  failChannex(key, 'POST /availability', 401);
  await client.channel.pause({ id });
  await runQueuedJobs(org);
  expect((await client.channel.get({ id })).status).toBe('paused');
  expect(integrationOf(org, 'channex')).toEqual({ state: 'attention', count: 0 });
  failChannex(key, 'POST /availability', 403);
  await client.channel.sync({ id });
  await runQueuedJobs(org);
  expect(
    (await eventsOf(org)).filter((event) => event.type === 'pms.channel.failing'),
  ).toHaveLength(1);
  await client.channel.sync({ id });
  await runQueuedJobs(org);
  expect((await client.channel.get({ id })).status).toBe('paused');
  expect(integrationOf(org, 'channex')).toEqual({ state: 'ready', count: null });
  expect(channexOf(key).availability.at(-1)).toEqual([
    rates(daysFromNow(0), LAST, { availability: 0 }),
  ]);
});

it('does not spend a retry while the channel rate limit is active', async () => {
  const { org, client, key, connection, place } = await setUp();
  failChannex(key, 'POST /availability', 429, 120);
  await client.reservation.create({ ...stayOf(place, 3, 4), confirm: true });
  await runQueuedJobs(org);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.now() + 60000);
  await client.reservation.create({ ...stayOf(place, 5, 6), confirm: true });
  await runQueuedJobs(org);
  const log = await client.channel.messages({ id: connection.id, kind: 'availability' });
  expect(log.items.map((m) => m.result)).toEqual(['retry', 'ok']);
  vi.setSystemTime(Date.now() + 61000);
  await runQueuedJobs(org, true);
  expect((await client.channel.get({ id: connection.id })).errorSince).toBeNull();
});
