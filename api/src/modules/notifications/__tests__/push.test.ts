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

/** Answers Expo from `tickets` and keeps what was sent; every other fetch goes through. */
const expo = (tickets: Tickets = ok, status = 200) => {
  const requests: { headers: Headers; messages: Push[] }[] = [];

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : input.toString();

    if (url !== EXPO) return realFetch(input, init);

    const messages = Sent.parse(JSON.parse(typeof init?.body === 'string' ? init.body : '[]'));

    requests.push({ headers: new Headers(init?.headers), messages });

    return new Response(JSON.stringify({ data: tickets(messages) }), { status });
  });

  return requests;
};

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

    expo((request) =>
      request.map(({ to }) =>
        to === 't2'
          ? { status: 'error', details: { error: 'DeviceNotRegistered' } }
          : { status: 'ok' },
      ),
    );

    await register(org, 'a', ['t1', 't2', 't3']);
    await pushNotice(org, ['a'], notice);

    const left = await devicesOf(org, ['a']);

    expect(left.map(({ token }) => token).toSorted()).toEqual(['t1', 't3']);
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

    expo(ok, 500);

    const { org } = await team();

    const answers = (await runQueuedJobs(org))
      .filter(({ name }) => name === NOTIFY_JOB)
      .map(({ status }) => status);

    expect(answers).toEqual([204]);
    expect(sentNotifications(org)).toHaveLength(1);
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: org, notice: 'pms.reservation.created', count: 2 }),
      'push failed',
    );
  });
});
