import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { z } from 'zod';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { config } from '#/config.ts';
import { withOrg } from '#/db/client.ts';
import { pushDevices } from '#/db/schema/pushDevices.ts';
import { logger } from '#/runtime/logger.ts';
import { NOTIFY_JOB } from '#/core.ts';
import { addMember, sentNotifications } from '#/test/fake-team.ts';
import { clientAs, hotel, newOrg, stayOf } from '#/test/helpers.ts';
import { JOB_TOKEN, runQueuedJobs, serveApi } from '#/test/jobs.ts';
import { devicesOf } from '#/modules/devices/services/devices.ts';
import { pushNotice } from '../services/push.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof Sdk>()),
  verifyCoreJob: async (authorization: string | undefined, body: string) => {
    if (authorization !== `Bearer ${JOB_TOKEN}`) throw new Error('invalid signature');

    return PluginJobDelivery.parse(JSON.parse(body));
  },
}));

serveApi();

const EXPO = 'https://exp.host/--/api/v2/push/send';

const realFetch = globalThis.fetch;

const Sent = z.array(
  z.object({
    to: z.string(),
    title: z.string(),
    body: z.string().optional(),
    data: z.record(z.string(), z.string()),
    sound: z.string(),
    priority: z.string(),
  }),
);

type Push = z.infer<typeof Sent>[number];

type Tickets = (request: Push[]) => unknown[];

const ok = (request: Push[]) => request.map(() => ({ status: 'ok' }));

/** What Expo does with request `n` (from 1): answers with a status, or never answers. */
type Behaviour = number | ((n: number) => number | 'hang');

/** Answers Expo from `tickets` and keeps what was sent; every other fetch goes through. */
const expo = (tickets: Tickets = ok, behave: Behaviour = 200) => {
  const requests: { headers: Headers; messages: Push[] }[] = [];

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : input.toString();

    if (url !== EXPO) return realFetch(input, init);

    const messages = Sent.parse(JSON.parse(typeof init?.body === 'string' ? init.body : '[]'));

    requests.push({ headers: new Headers(init?.headers), messages });

    const outcome = typeof behave === 'function' ? behave(requests.length) : behave;

    if (outcome === 'hang') {
      const signal = init?.signal;

      return new Promise<Response>((_, reject) => {
        const stop = () => reject(new Error('aborted'));

        if (signal?.aborted) stop();

        signal?.addEventListener('abort', stop);
      });
    }

    return new Response(JSON.stringify({ data: tickets(messages) }), { status: outcome });
  });

  return requests;
};

const gone = (token: string) => (request: Push[]) =>
  request.map(({ to }) =>
    to === token
      ? { status: 'error', details: { error: 'DeviceNotRegistered' } }
      : { status: 'ok' },
  );

const notice = {
  title: 'Room 12 is ready',
  body: 'Housekeeping finished',
  data: { kind: 'pms.task.done', entityType: 'pms.task', entityId: 'e1', propertyId: 'p1' },
};

const register = (org: string, userId: string, tokens: string[]) =>
  withOrg(org, (tx) =>
    tx.insert(pushDevices).values(
      tokens.map((token) => ({
        orgId: org,
        userId,
        token,
        platform: 'android' as const,
        locale: 'mn' as const,
      })),
    ),
  );

afterEach(() => {
  vi.restoreAllMocks();
  config.expoAccessToken = undefined;
});

describe('push to phones', () => {
  it("sends a notice to each recipient's phones", async () => {
    const org = newOrg();
    const requests = expo();

    await register(org, 'a', ['t1', 't2']);
    await register(org, 'b', ['t3']);
    await register(org, 'c', ['t4']);

    await pushNotice(org, ['a', 'b'], notice);

    expect(requests).toHaveLength(1);
    expect(requests[0]?.messages.map(({ to }) => to).toSorted()).toEqual(['t1', 't2', 't3']);
    expect(requests[0]?.messages[0]).toEqual({
      to: requests[0]?.messages[0]?.to,
      ...notice,
      sound: 'default',
      priority: 'high',
    });
  });

  it('sends 100 messages a request at most', async () => {
    const org = newOrg();
    const requests = expo();

    await register(
      org,
      'a',
      Array.from({ length: 250 }, (_, index) => `t${index}`),
    );

    await pushNotice(org, ['a'], notice);

    expect(requests.map(({ messages }) => messages.length)).toEqual([100, 100, 50]);
  });

  it('forgets phones Expo no longer knows', async () => {
    const org = newOrg();

    expo(gone('t4'));

    await register(org, 'a', ['t1', 't2', 't3', 't4', 't5', 't6']);
    await pushNotice(org, ['a'], notice);

    const left = await devicesOf(org, ['a']);

    expect(left.map(({ token }) => token).toSorted()).toEqual(['t1', 't2', 't3', 't5', 't6']);
  });

  it('forgets a phone from a later batch', async () => {
    const org = newOrg();
    let bad = '';
    let batch = 0;

    await register(
      org,
      'a',
      Array.from({ length: 130 }, (_, index) => `t${index}`),
    );

    expo((request) => {
      batch += 1;
      bad = batch === 2 ? (request[5]?.to ?? '') : bad;

      return request.map(({ to }, index) =>
        batch === 2 && index === 5
          ? { status: 'error', details: { error: 'DeviceNotRegistered' } }
          : { status: 'ok', to },
      );
    });

    await pushNotice(org, ['a'], notice);

    const left = (await devicesOf(org, ['a'])).map(({ token }) => token);

    expect(bad).not.toBe('');
    expect(left).toHaveLength(129);
    expect(left).not.toContain(bad);
  });

  it('goes on with the next batch when one fails, and forgets from those that worked', async () => {
    const org = newOrg();
    const warn = vi.spyOn(logger, 'warn');
    let bad = '';

    await register(
      org,
      'a',
      Array.from({ length: 130 }, (_, index) => `t${index}`),
    );

    const requests = expo(
      (request) => {
        bad = request[2]?.to ?? '';

        return request.map((_, index) =>
          index === 2
            ? { status: 'error', details: { error: 'DeviceNotRegistered' } }
            : { status: 'ok' },
        );
      },
      (n) => (n === 1 ? 500 : 200),
    );

    await pushNotice(org, ['a'], notice);

    const left = (await devicesOf(org, ['a'])).map(({ token }) => token);

    expect(requests.map(({ messages }) => messages.length)).toEqual([100, 30]);
    expect(warn).toHaveBeenCalledWith(expect.objectContaining({ orgId: org }), 'push failed');
    expect(left).toHaveLength(129);
    expect(left).not.toContain(bad);
  });

  it('gives up on an Expo that never answers', async () => {
    const org = newOrg();
    const warn = vi.spyOn(logger, 'warn');

    const timeout = vi
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValue(AbortSignal.abort(new DOMException('timed out', 'TimeoutError')));

    expo(ok, () => 'hang');

    await register(org, 'a', ['t1']);
    await pushNotice(org, ['a'], notice);

    expect(timeout).toHaveBeenCalledWith(15_000);
    expect(warn).toHaveBeenCalledWith(expect.objectContaining({ orgId: org }), 'push failed');
  });

  it('keeps phones when Expo fails for another reason', async () => {
    const org = newOrg();

    expo((request) =>
      request.map(() => ({ status: 'error', details: { error: 'MessageRateExceeded' } })),
    );

    await register(org, 'a', ['t1']);
    await pushNotice(org, ['a'], notice);

    expect(await devicesOf(org, ['a'])).toHaveLength(1);
  });

  it('sends the access token when configured, and none otherwise', async () => {
    const org = newOrg();
    const requests = expo();

    await register(org, 'a', ['t1']);

    await pushNotice(org, ['a'], notice);

    config.expoAccessToken = 'secret-token';

    await pushNotice(org, ['a'], notice);

    expect(requests.map(({ headers }) => headers.get('authorization'))).toEqual([
      null,
      'Bearer secret-token',
    ]);
    expect(requests[0]?.headers.get('content-type')).toBe('application/json');
    expect(requests[0]?.headers.get('accept')).toBe('application/json');
  });

  it('makes no request when nobody has a phone', async () => {
    const org = newOrg();
    const requests = expo();

    await pushNotice(org, ['a'], notice);

    expect(requests).toEqual([]);
  });
});

const team = async () => {
  const org = newOrg();
  const ids = { owner: `owner-${org}`, admin: `admin-${org}`, desk: `desk-${org}` };

  addMember(org, ids.owner, 'owner');
  addMember(org, ids.admin, 'admin');
  addMember(org, ids.desk);

  await register(org, ids.owner, ['owner-phone']);
  await register(org, ids.admin, ['admin-phone']);
  await register(org, ids.desk, ['desk-phone']);

  const place = await hotel(clientAs(org), 3);

  await clientAs(org, undefined, ids.desk).reservation.create(stayOf(place, 3, 5));

  return { org, place };
};

describe('push with team notifications', () => {
  it('skips the actor, pushing to the members core notifies', async () => {
    const requests = expo();
    const { org, place } = await team();

    await runQueuedJobs(org);

    const [created] = sentNotifications(org);

    expect(created?.userIds).toHaveLength(2);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.messages.map(({ to }) => to).toSorted()).toEqual([
      'admin-phone',
      'owner-phone',
    ]);
    expect(requests[0]?.messages[0]).toMatchObject({
      title: created?.title,
      body: created?.body,
      data: {
        kind: created?.kind,
        entityType: created?.entityType,
        entityId: created?.entityId,
        propertyId: place.property.id,
      },
    });
  });

  it('a push failure leaves the notice sent', async () => {
    const warn = vi.spyOn(logger, 'warn');
    const info = vi.spyOn(logger, 'info');

    expo(ok, 500);

    const { org } = await team();

    const answers = (await runQueuedJobs(org))
      .filter(({ name }) => name === NOTIFY_JOB)
      .map(({ status }) => status);

    expect(answers).toEqual([204]);
    expect(sentNotifications(org)).toHaveLength(1);
    expect(info).toHaveBeenCalledWith({ orgId: org, job: NOTIFY_JOB, done: 2 }, 'job done');
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: org, notice: 'pms.reservation.created', count: 2 }),
      'push failed',
    );
  });

  it('a job that Expo never answers still completes', async () => {
    const warn = vi.spyOn(logger, 'warn');

    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(
      AbortSignal.abort(new DOMException('timed out', 'TimeoutError')),
    );
    expo(ok, () => 'hang');

    const { org } = await team();

    const answers = (await runQueuedJobs(org))
      .filter(({ name }) => name === NOTIFY_JOB)
      .map(({ status }) => status);

    expect(answers).toEqual([204]);
    expect(warn).toHaveBeenCalledWith(expect.objectContaining({ orgId: org }), 'push failed');
  });

  it('pushes once when the same job runs again', async () => {
    const requests = expo();
    const { org } = await team();

    await runQueuedJobs(org);
    await runQueuedJobs(org, true);

    expect(sentNotifications(org)).toHaveLength(1);
    expect(requests).toHaveLength(1);
  });
});
