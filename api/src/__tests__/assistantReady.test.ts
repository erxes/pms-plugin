import {
  PEOPLE_ONLY_EXTENSION,
  PERMISSIONS_EXTENSION,
  READS_EXTENSION,
} from '@erxes/core-contract';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { createApp } from '#/server.ts';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';
import { fakeCoreSessions } from '#/test/session.ts';

const Operation = z.object({
  operationId: z.string(),
  summary: z.string().optional(),
  [READS_EXTENSION]: z.literal(true).optional(),
  [PERMISSIONS_EXTENSION]: z.array(z.string()).optional(),
  [PEOPLE_ONLY_EXTENSION]: z.literal(true).optional(),
});

const MemberDoc = z.object({
  paths: z.record(z.string(), z.object({ post: Operation.optional(), get: Operation.optional() })),
});

let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;
let tokens: Awaited<ReturnType<typeof fakeCoreSessions>>;

beforeAll(async () => {
  tokens = await fakeCoreSessions();

  await new Promise<void>((resolve) => {
    server = createApp().listen(0, () => resolve());
  });

  const address = server.address();

  if (!address || typeof address === 'string') throw new Error('not listening on a port');

  base = `http://127.0.0.1:${address.port}`;
});

afterAll(() => {
  server.close();
});

const operations = async (name = 'member') => {
  const doc = MemberDoc.parse(await (await fetch(`${base}/api/openapi/${name}.json`)).json());

  return Object.values(doc.paths).flatMap((item) => [item.post, item.get].filter((op) => !!op));
};

const operation = async (id: string) => (await operations()).find((op) => op.operationId === id);

describe('the assistant calls the member routes', () => {
  it('creates a housekeeping task due at a date-time sent as JSON', async () => {
    const orgId = newOrg();
    const { rooms } = await hotel(clientAs(orgId));
    const token = await tokens(orgId, 'user-1', [PERMISSIONS.housekeepingManage]);

    const response = await fetch(`${base}/api/v1/housekeeping/create`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ roomId: rooms[0]?.id, dueAt: '2026-10-01T09:30:00+08:00' }),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ dueAt: '2026-10-01T01:30:00.000Z' });
  });

  it('runs a report as a read and a booking as a write, each with its permission', async () => {
    expect(await operation('report.summary')).toMatchObject({
      [READS_EXTENSION]: true,
      [PERMISSIONS_EXTENSION]: [PERMISSIONS.reportView],
    });

    expect(await operation('payment.gateways')).toMatchObject({ [READS_EXTENSION]: true });

    const create = await operation('reservation.create');

    expect(create?.[READS_EXTENSION]).toBeUndefined();
    expect(create?.[PERMISSIONS_EXTENSION]).toEqual([PERMISSIONS.reservationManage]);

    // A member's own phone needs no permission, but it is a write, never a read.
    expect((await operation('device.register'))?.[READS_EXTENSION]).toBeUndefined();
    expect((await operation('device.unregister'))?.[READS_EXTENSION]).toBeUndefined();
  });

  it('reads the channel manager with its permissions and leaves keys, MTO’s code and go-live to people', async () => {
    expect(await operation('report.channels')).toMatchObject({
      [READS_EXTENSION]: true,
      [PERMISSIONS_EXTENSION]: [PERMISSIONS.reportView],
    });
    expect(await operation('inventory.oversold')).toMatchObject({
      [READS_EXTENSION]: true,
      [PERMISSIONS_EXTENSION]: [PERMISSIONS.reservationView],
    });
    expect(await operation('channelListing.validate')).toMatchObject({
      [READS_EXTENSION]: true,
      [PERMISSIONS_EXTENSION]: [PERMISSIONS.channelView],
    });

    const retry = await operation('channelBooking.retry');

    expect(retry?.[READS_EXTENSION]).toBeUndefined();
    expect(retry?.[PERMISSIONS_EXTENSION]).toEqual([PERMISSIONS.channelManage]);

    const forPeople = (await operations())
      .filter((op) => op[PEOPLE_ONLY_EXTENSION])
      .map((op) => op.operationId)
      .toSorted();

    expect(forPeople).toEqual([
      'channel.activate',
      'channel.saveKey',
      'channel.screen',
      'mto.connect',
      'mto.remove',
    ]);
  });

  it('serves documents small enough for core to read, each error response written once', async () => {
    // Core's assistant skips a plugin API document over 4 MB, and with it every route.
    for (const audience of ['member', 'portal']) {
      const body = await (await fetch(`${base}/api/openapi/${audience}.json`)).text();

      expect(new TextEncoder().encode(body).length).toBeLessThan(4_000_000);
    }

    const Ref = z.object({ $ref: z.string() });

    const doc = z
      .object({
        paths: z.record(
          z.string(),
          z.object({ post: z.object({ responses: z.record(z.string(), z.unknown()) }).optional() }),
        ),
        components: z.object({ responses: z.record(z.string(), z.unknown()) }),
      })
      .parse(await (await fetch(`${base}/api/openapi/member.json`)).json());

    const responses = doc.paths['/v1/reservation/create']?.post?.responses ?? {};
    const conflict = Ref.parse(responses['409']);

    expect(responses['200']).not.toHaveProperty('$ref');

    const Conflicts = z.object({
      content: z.object({
        'application/json': z.object({
          schema: z.object({
            oneOf: z.array(
              z.object({
                properties: z.object({ code: z.object({ const: z.string().optional() }) }),
              }),
            ),
          }),
        }),
      }),
    });

    const shared = Conflicts.parse(
      doc.components.responses[conflict.$ref.replace('#/components/responses/', '')],
    );

    const codes = shared.content['application/json'].schema.oneOf.map(
      ({ properties }) => properties.code.const,
    );

    expect(codes).toContain('TAKEN');
  });

  it.each(['member', 'portal'])('says what every %s route does', async (name) => {
    const unsaid = (await operations(name))
      .filter((op) => !op.summary?.trim())
      .map((op) => op.operationId);

    expect(unsaid).toEqual([]);
  });
});
