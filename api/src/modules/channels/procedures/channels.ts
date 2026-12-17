import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { channelMessages, MESSAGE_KINDS } from '#/db/schema/channels.ts';
import { firstPageTotal, Page, pageOf, pageOutput } from '#/lib/pagination.ts';
import { Day, Id } from '#/lib/validation.ts';
import { inProperty, ofRecord, Within } from '#/modules/access/scope.ts';
import { accessOf } from '#/modules/access/services/access.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { callsCore, reads, readsCore } from '#/orpc.ts';
import { ADAPTERS } from '../adapters.ts';
import { accountOf, asked, loadAccount, reportState } from '../services/accounts.ts';
import { connectChannel } from '../services/connect.ts';
import {
  connectedElsewhere,
  detailOf,
  listConnections,
  loadConnection,
} from '../services/connections.ts';
import { refuseSupport } from '../services/member.ts';
import { refreshChannelList } from '../services/otas.ts';
import { ConnectionDetail, ListedConnection, Message, RemoteProperty } from '../types/channels.ts';

const list = reads(PERMISSIONS.channelView)
  .use(inProperty())
  .route({
    summary: 'The properties connected to the channel manager, with how their sync is going',
  })
  .input(z.object({ propertyId: Id }))
  .output(z.array(ListedConnection))
  .handler(({ input, context: { tx } }) => listConnections(tx, input.propertyId));

const get = reads(PERMISSIONS.channelView)
  .use(ofRecord('connection'))
  .route({ summary: 'A connection with the room types and rate plans it sells' })
  .input(Within.extend({ id: Id }))
  .output(ConnectionDetail)
  .handler(({ input, context: { tx } }) => detailOf(tx, input.id));

const properties = readsCore(PERMISSIONS.channelView)
  .route({
    summary: 'The properties on the channel manager account, to link one that is already there',
    description:
      'One connected to a property the member does not work in is left out; one connected to none is listed.',
  })
  .input(z.object({}))
  .output(z.array(RemoteProperty))
  .handler(async ({ context: { member } }) => {
    const { account, hidden } = await withOrg(member.orgId, async (tx) => ({
      account: await loadAccount(tx, 'channex'),
      hidden: await connectedElsewhere(tx, await accessOf(tx, member)),
    }));

    const key = await accountOf(member.orgId, account);
    const listed = await asked(ADAPTERS[account.adapter].properties(key));

    return listed.filter((property) => !hidden.has(property.externalId));
  });

const Connecting = z.discriminatedUnion('mode', [
  z.object({ propertyId: Id, mode: z.literal('create') }),
  z.object({ propertyId: Id, mode: z.literal('link'), externalId: Id }),
]);

const connect = callsCore(PERMISSIONS.channelManage)
  .use(inProperty())
  .route({
    summary:
      'Connects a property to the channel manager: makes it there with its room types and rate plans, or links one already there. Nothing is sold until it is activated',
  })
  .input(Connecting)
  .output(ConnectionDetail)
  .handler(async ({ input, context: { member } }) => {
    refuseSupport(member, 'connect a property to a channel manager');

    const connection = await connectChannel(member, input);

    await reportState(member.orgId);

    return withOrg(member.orgId, (tx) => detailOf(tx, connection.id));
  });

const refreshChannels = callsCore(PERMISSIONS.channelManage)
  .use(ofRecord('connection'))
  .route({ summary: 'Refreshes the active OTA channels for this connection' })
  .input(Within.extend({ id: Id }))
  .output(ConnectionDetail)
  .handler(({ input, context: { member } }) => refreshChannelList(member.orgId, input.id));

const FAILED = ['retry', 'refused', 'unauthorized', 'dead'] as const;

const messages = reads(PERMISSIONS.channelView)
  .use(ofRecord('connection'))
  .route({
    summary: 'What PMS sent to the channel manager and what it answered, newest first',
    description: '`from` and `to` are days at the property, inclusive.',
  })
  .input(
    Page.extend({
      ...Within.shape,
      id: Id,
      kind: z.enum(MESSAGE_KINDS).optional(),
      failed: z.boolean().optional(),
      from: Day.optional(),
      to: Day.optional(),
    }),
  )
  .output(pageOutput(Message))
  .handler(async ({ input, context: { tx } }) => {
    const connection = await loadConnection(tx, input.id);
    const { timezone } = await loadProperty(tx, connection.propertyId);
    const day = sql`(${channelMessages.createdAt} at time zone ${timezone})::date`;

    const query = tx
      .select({
        id: channelMessages.id,
        direction: channelMessages.direction,
        kind: channelMessages.kind,
        result: sql<
          typeof channelMessages.$inferSelect.result
        >`case when ${channelMessages.exhausted} then 'dead' else ${channelMessages.result} end`,
        httpStatus: channelMessages.httpStatus,
        summary: channelMessages.summary,
        error: channelMessages.error,
        externalId: channelMessages.externalId,
        cells: channelMessages.cells,
        durationMs: channelMessages.durationMs,
        payload: channelMessages.payload,
        createdAt: channelMessages.createdAt,
      })
      .from(channelMessages)
      .where(
        and(
          eq(channelMessages.connectionId, input.id),
          input.kind ? eq(channelMessages.kind, input.kind) : undefined,
          input.failed ? inArray(channelMessages.result, [...FAILED]) : undefined,
          input.from ? sql`${day} >= ${input.from}::date` : undefined,
          input.to ? sql`${day} <= ${input.to}::date` : undefined,
          input.cursor
            ? sql`(${channelMessages.createdAt}, ${channelMessages.id}) < (select m.created_at, m.id from pms_channel_messages m where m.id = ${input.cursor})`
            : undefined,
        ),
      );

    const total = await firstPageTotal(tx, input.cursor, query);

    const rows = await query
      .orderBy(desc(channelMessages.createdAt), desc(channelMessages.id))
      .limit(input.limit + 1);

    return { ...pageOf(rows, input.limit), ...total };
  });

export const connectionProcedures = { list, get, properties, connect, refreshChannels, messages };
