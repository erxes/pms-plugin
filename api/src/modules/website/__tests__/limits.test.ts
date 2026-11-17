import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { sql } from 'drizzle-orm';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { SWEEP_JOB } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { inOrder } from '#/lib/sequence.ts';
import { addCustomer } from '#/test/fake-core.ts';
import { clientAs, newOrg } from '#/test/helpers.ts';
import { JOB_TOKEN, runJob, serveApi } from '#/test/jobs.ts';
import { fakeCustomerTokens } from '#/test/session.ts';
import { servedApp, websiteKey } from '#/test/website.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof Sdk>()),
  verifyCoreJob: async (authorization: string | undefined, body: string) => {
    if (authorization !== `Bearer ${JOB_TOKEN}`) throw new Error('invalid signature');

    return PluginJobDelivery.parse(JSON.parse(body));
  },
}));

serveApi();

// Two replicas of the plugin on one database.
const replicas = [servedApp(), servedApp()];

let tokenFor: Awaited<ReturnType<typeof fakeCustomerTokens>>;

beforeAll(async () => {
  tokenFor = await fakeCustomerTokens();
});

interface Call {
  path: string;
  replica?: number;
  from?: string;
  key?: string;
  token?: string;
  body?: unknown;
}

const send = async (call: Call) => {
  const base = replicas[call.replica ?? 0]?.() ?? '';

  const response = await fetch(`${base}${call.path}`, {
    method: call.body === undefined ? 'GET' : 'POST',
    headers: {
      ...(call.from ? { 'x-forwarded-for': call.from } : {}),
      ...(call.key ? { 'x-api-key': call.key } : {}),
      ...(call.token ? { authorization: `Bearer ${call.token}` } : {}),
      ...(call.body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: call.body === undefined ? undefined : JSON.stringify(call.body),
  });

  await response.arrayBuffer();

  return response;
};

/** `count` calls, 100 at a time; every one is let through. */
const burst = async (count: number, call: (index: number) => Call) => {
  const statuses: number[] = [];

  await inOrder(Array.from({ length: count / 100 }), async (_, round) => {
    const answers = await Promise.all(
      Array.from(
        { length: 100 },
        async (__, index) => (await send(call(round * 100 + index))).status,
      ),
    );

    statuses.push(...answers);
  });

  expect(statuses.filter((status) => status !== 200)).toEqual([]);
};

const keyOf = async (org: string) => websiteKey(clientAs(org));

describe('website limits', () => {
  it('counts a site across replicas and addresses, and not another site', async () => {
    const busy = await keyOf(newOrg());
    const quiet = await keyOf(newOrg());

    await burst(1200, (index) => ({
      path: '/public/v1/properties',
      key: busy,
      replica: index % 2,
      from: `10.0.0.${index % 4}`,
    }));

    const refused = await send({ path: '/public/v1/properties', key: busy, from: '10.0.0.9' });

    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(refused.headers.get('ratelimit-policy')).toContain('"site";q=1200');
    expect((await send({ path: '/public/v1/properties', key: quiet })).status).toBe(200);
  }, 30_000);

  it('counts each address on its own, so one client cannot spend the site', async () => {
    const key = await keyOf(newOrg());

    await burst(600, () => ({ path: '/public/v1/properties', key, from: '10.1.0.1' }));

    expect((await send({ path: '/public/v1/properties', key, from: '10.1.0.1' })).status).toBe(429);
    expect((await send({ path: '/public/v1/properties', key, from: '10.1.0.2' })).status).toBe(200);
  }, 30_000);

  it('opens a new window once the minute has passed, and the sweep drops spent counts', async () => {
    const org = newOrg();
    const key = await keyOf(org);

    const lookup = {
      path: '/public/v1/reservations/lookup',
      key,
      body: { code: 'x', email: 'a@b.co' },
    };

    await inOrder(Array.from({ length: 60 }), () => send(lookup));

    expect((await send(lookup)).status).toBe(429);

    await withOrg(org, (tx) =>
      tx.execute(sql`update pms_rate_limits set resets_at = now() - interval '1 second'`),
    );

    expect(await runJob(org, SWEEP_JOB)).toBe(204);
    expect(
      await withOrg(org, (tx) => tx.execute(sql`select 1 from pms_rate_limits`)),
    ).toMatchObject({ rows: [] });
    expect((await send(lookup)).status).not.toBe(429);
  }, 30_000);
});

const cancel = (token: string | undefined, replica: number) =>
  send({ path: '/customer/reservations/R-1/cancel', token, replica, body: {} });

describe('guest limits', () => {
  it('lets a guest pay or cancel 20 times a minute, counted for each guest', async () => {
    const org = newOrg();

    await keyOf(org);

    const [first, second] = await Promise.all(
      ['Saraa', 'Bold'].map((firstName) => tokenFor(org, addCustomer(org, { firstName }).id)),
    );

    await inOrder(Array.from({ length: 20 }), async (_, index) => {
      expect((await cancel(first, index % 2)).status).not.toBe(429);
    });

    expect((await cancel(first, 0)).status).toBe(429);
    expect((await cancel(second, 1)).status).not.toBe(429);
  }, 30_000);
});
