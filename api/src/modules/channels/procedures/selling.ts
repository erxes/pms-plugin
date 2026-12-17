import type { PluginMember } from '@erxes/plugin-sdk';
import { forPeople } from '@erxes/core-contract';
import { count, eq } from 'drizzle-orm';
import { z } from 'zod';
import { CHANNEL_PUSH_JOB, PERMISSIONS } from '#/core.ts';
import { type Tx, lockKey, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import type { CONNECTION_STATUSES } from '#/db/schema/channels.ts';
import { channelConnections, channelRateMaps, channelRoomMaps } from '#/db/schema/channels.ts';
import { fail } from '#/lib/errors.ts';
import { Id } from '#/lib/validation.ts';
import { ofRecord, Within } from '#/modules/access/scope.ts';
import { callsCore, writes } from '#/orpc.ts';
import { ADAPTERS } from '../adapters.ts';
import { accountOf, asked, reportState } from '../services/accounts.ts';
import { connectionAt, detailOf, loadConnection } from '../services/connections.ts';
import { queuePush } from '../services/hook.ts';
import { refuseSupport } from '../services/member.ts';
import { ConnectionDetail } from '../types/channels.ts';

type Status = (typeof CONNECTION_STATUSES)[number];

const assertMapped = async (tx: Tx, connectionId: string) => {
  const [rooms] = await tx
    .select({ count: count() })
    .from(channelRoomMaps)
    .where(eq(channelRoomMaps.connectionId, connectionId));

  const [plans] = await tx
    .select({ count: count() })
    .from(channelRateMaps)
    .where(eq(channelRateMaps.connectionId, connectionId));

  if (!rooms?.count || !plans?.count) {
    throw fail('NOT_MAPPED', 'Map at least one room type and one rate plan first');
  }
};

interface Move {
  id: string;
  to: Status;
  from: Status[];
  action: `pms.${string}`;
}

/** Moves a connection to `to` and queues a push of what it now sells, then updates the integration tile. */
const move = async (member: PluginMember, { id, to, from, action }: Move) => {
  const { orgId, userId } = member;

  const detail = await withOrg(orgId, async (tx) => {
    await lockKey(tx, orgId, `${CHANNEL_PUSH_JOB}:${id}`);
    const connection = await loadConnection(tx, id, 'update');

    if (connection.status === to) return detailOf(tx, id);

    if (!from.includes(connection.status)) {
      throw fail('WRONG_STATUS', `The connection is ${connection.status}`, {
        status: connection.status,
      });
    }

    if (to === 'active') await assertMapped(tx, id);

    await tx
      .update(channelConnections)
      .set(
        to === 'active'
          ? {
              status: to,
              closeoutAlerted: false,
              pushFailures: 0,
              pushRetryAt: null,
              activatedAt: new Date(),
              activatedBy: userId,
              fullSyncAt: null,
            }
          : { status: to, closeoutAlerted: false, pushFailures: 0, pushRetryAt: null },
      )
      .where(eq(channelConnections.id, id));

    await queuePush(tx, orgId, id);

    const moved = await detailOf(tx, id);

    await recordAudit(tx, {
      orgId,
      userId,
      action,
      targetType: 'channel',
      targetId: id,
      targetLabel: moved.propertyName,
      changes: { status: { from: connection.status, to } },
    });

    return moved;
  });

  await reportState(orgId);

  return detail;
};

const activate = callsCore(PERMISSIONS.channelManage)
  .use(ofRecord('connection'))
  .route({
    summary:
      'Starts selling a connection: PMS sends its rooms, prices and restrictions for 500 nights and takes its bookings',
    spec: forPeople,
  })
  .input(Within.extend({ id: Id }))
  .output(ConnectionDetail)
  .handler(({ input, context: { member } }) =>
    move(member, {
      id: input.id,
      to: 'active',
      from: ['mapping', 'paused'],
      action: 'pms.channel.activated',
    }),
  );

const pause = callsCore(PERMISSIONS.channelManage)
  .use(ofRecord('connection'))
  .route({
    summary: 'Stops selling: PMS sends no rooms for sale until the connection is activated again',
  })
  .input(Within.extend({ id: Id }))
  .output(ConnectionDetail)
  .handler(({ input, context: { member } }) =>
    move(member, {
      id: input.id,
      to: 'paused',
      from: ['active', 'failing'],
      action: 'pms.channel.paused',
    }),
  );

const sync = writes(PERMISSIONS.channelManage)
  .use(ofRecord('connection'))
  .route({
    summary: 'Sends every night again, not only the ones that changed; retries a push given up on',
  })
  .input(Within.extend({ id: Id }))
  .output(ConnectionDetail)
  .handler(async ({ input, context: { tx, member } }) => {
    await lockKey(tx, member.orgId, `${CHANNEL_PUSH_JOB}:${input.id}`);
    const connection = await loadConnection(tx, input.id, 'update');

    if (connection.status === 'mapping') {
      throw fail('WRONG_STATUS', 'Activate the connection first', { status: connection.status });
    }

    await tx
      .update(channelConnections)
      .set({ fullSyncAt: null, pushFailures: 0, pushRetryAt: null })
      .where(eq(channelConnections.id, connection.id));
    await queuePush(tx, member.orgId, connection.id);

    return detailOf(tx, connection.id);
  });

const screen = callsCore(PERMISSIONS.channelManage)
  .use(ofRecord('connection'))
  .route({
    summary:
      'A one-time link to the channel manager’s screen where the hotel connects OTAs such as Trip.com',
    spec: forPeople,
  })
  .input(
    Within.extend({
      id: Id,
      language: z
        .string()
        .regex(/^[a-z]{2}$/)
        .default('en'),
    }),
  )
  .output(z.object({ url: z.url() }))
  .handler(async ({ input, context: { member } }) => {
    refuseSupport(member, 'connect an OTA');

    const found = await withOrg(member.orgId, async (tx) => {
      await loadConnection(tx, input.id);

      return connectionAt(tx, input.id);
    });

    if (!found)
      throw fail('NOT_FOUND', 'Channel connection not found', { record: 'channel_connection' });

    const key = await accountOf(member.orgId, found.account);

    const url = await asked(
      ADAPTERS[found.account.adapter].channelScreen(key, {
        externalPropertyId: found.connection.externalId,
        username: member.userId,
        language: input.language,
      }),
    );

    return { url };
  });

export const sellingProcedures = { activate, pause, sync, screen };
