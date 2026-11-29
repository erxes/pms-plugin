import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { type Connected, connectedHotel, postWebhook, webhookOf } from '#/test/channels.ts';
import { fakeChannex } from '#/test/fake-channex.ts';
import { clientAs, newOrg } from '#/test/helpers.ts';
import { JOB_TOKEN, runQueuedJobs, serveApi } from '#/test/jobs.ts';
import { servedApp } from '#/test/website.ts';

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

const address = servedApp();

const setUp = async () => {
  const org = newOrg();

  return { org, connected: await connectedHotel(clientAs(org), org) };
};

/** Posts `body` as it is to the connection's webhook; the answer. */
const post = (connected: Connected, body: string, secret?: string) => {
  const hook = webhookOf(connected);

  return fetch(`${address()}${hook.path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-pms-secret': secret ?? hook.secret },
    body,
  });
};

const booking = (connected: Connected, revisionId: string, padding = '') =>
  JSON.stringify({
    event: 'booking',
    property_id: connected.connection.externalId,
    payload: { revision_id: revisionId, padding },
  });

describe('a webhook call PMS refuses', () => {
  it('says why, in a body the sender can read', async () => {
    const { connected } = await setUp();
    const { path } = webhookOf(connected);

    const unknown = await fetch(`${address()}${path.replace('/channex/', '/nope/')}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });

    const wrongSecret = await post(connected, booking(connected, 'rev-1'), 'wrong');

    const otherProperty = await post(
      connected,
      JSON.stringify({ event: 'booking', property_id: 'other', payload: { revision_id: 'r' } }),
    );

    const notJson = await post(connected, '{not json');

    await expect(unknown.json()).resolves.toEqual({
      code: 'NOT_FOUND',
      status: 404,
      message: 'No such webhook',
    });
    await expect(wrongSecret.json()).resolves.toEqual({
      code: 'UNAUTHORIZED',
      status: 401,
      message: 'The webhook secret is wrong',
    });
    await expect(otherProperty.json()).resolves.toEqual({
      code: 'BAD_REQUEST',
      status: 400,
      message: 'Not an event for this property',
    });
    await expect(notJson.json()).resolves.toEqual({
      code: 'BAD_REQUEST',
      status: 400,
      message: 'The body is not JSON, or is too large',
    });
  });

  it('takes a body up to a megabyte and refuses a larger one', async () => {
    const { connected } = await setUp();

    expect((await post(connected, booking(connected, 'rev-1', 'x'.repeat(500_000)))).status).toBe(
      200,
    );

    const large = await post(connected, booking(connected, 'rev-2', 'x'.repeat(1_100_000)));

    expect(large.status).toBe(413);
    await expect(large.json()).resolves.toMatchObject({ code: 'BAD_REQUEST', status: 413 });
  });
});

describe('the same booking revision sent twice', () => {
  it('queues one job to take it', async () => {
    const { org, connected } = await setUp();
    const { path, secret } = webhookOf(connected);
    const body: unknown = JSON.parse(booking(connected, 'rev-twice'));

    await postWebhook(address(), path, secret, body);
    await postWebhook(address(), path, secret, body);

    await expect(runQueuedJobs(org)).resolves.toHaveLength(1);
  });
});

describe('webhook calls for one connection', () => {
  it('are limited to 600 a minute, each connection on its own', async () => {
    const { connected } = await setUp();
    const { connected: other } = await setUp();
    const body = booking(connected, 'rev-1');

    const answers = await Promise.all(
      Array.from({ length: 600 }, () => post(connected, body, 'wrong')),
    );

    const first = answers[0];

    expect(answers.map((answer) => answer.status)).toEqual(Array(600).fill(401));
    expect(first?.headers.get('ratelimit-policy')).toContain('q=600');
    expect(first?.headers.get('x-ratelimit-limit')).toBeNull();
    expect((await post(connected, body)).status).toBe(429);
    expect((await post(other, booking(other, 'rev-1'))).status).toBe(200);
  });
});
