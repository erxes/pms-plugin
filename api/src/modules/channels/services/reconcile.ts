import { and, eq, inArray, isNotNull, lt } from 'drizzle-orm';
import { type Tx, withOrg } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { channelBookings } from '#/db/schema/channelBookings.ts';
import { channelAccounts, channelConnections, channelMessages } from '#/db/schema/channels.ts';
import { properties } from '#/db/schema/property.ts';
import { CHANNEL_ACTOR } from '#/lib/actors.ts';
import { inOrder } from '#/lib/sequence.ts';
import { logger } from '#/runtime/logger.ts';
import type { Account, Revision } from '../adapter.ts';
import { ADAPTERS } from '../adapters.ts';
import { type AccountRow, accountColumns, accountOf, reportState } from './accounts.ts';
import { queuePush } from './hook.ts';
import { failureOf, logMessage } from './messages.ts';
import { type Link, takeRevision } from './take.ts';

/** How long pushes may fail before the connection is called failing. */
const FAILING_AFTER_MS = 30 * 60_000;

const DAY_MS = 86_400_000;

/** Message payloads and raw bookings, which can hold guest contact, are emptied after this. */
const KEEP_PAYLOADS_DAYS = 30;

const KEEP_MESSAGES_DAYS = 90;

interface Live {
  id: string;
  propertyId: string;
  externalId: string;
  status: (typeof channelConnections.$inferSelect)['status'];
  account: AccountRow;
}

const liveConnections = (tx: Tx): Promise<Live[]> =>
  tx
    .select({
      id: channelConnections.id,
      propertyId: channelConnections.propertyId,
      externalId: channelConnections.externalId,
      status: channelConnections.status,
      account: accountColumns,
    })
    .from(channelConnections)
    .innerJoin(channelAccounts, eq(channelConnections.accountId, channelAccounts.id));

/** Calls a connection failing once its pushes have failed for 30 minutes. */
const flagFailing = async (tx: Tx, orgId: string) => {
  const failing = await tx
    .update(channelConnections)
    .set({ status: 'failing' })
    .where(
      and(
        eq(channelConnections.status, 'active'),
        lt(channelConnections.errorSince, new Date(Date.now() - FAILING_AFTER_MS)),
      ),
    )
    .returning({
      id: channelConnections.id,
      propertyId: channelConnections.propertyId,
      lastError: channelConnections.lastError,
    });

  if (!failing.length) return 0;

  const names = await tx
    .select({ id: properties.id, name: properties.name })
    .from(properties)
    .where(
      inArray(
        properties.id,
        failing.map((connection) => connection.propertyId),
      ),
    );

  const nameOf = new Map(names.map((property) => [property.id, property.name]));

  await inOrder(failing, (connection) =>
    publishEvent(tx, {
      orgId,
      propertyId: connection.propertyId,
      type: 'pms.channel.failing',
      entityType: 'channel',
      entityId: connection.id,
      payload: {
        connectionId: connection.id,
        propertyId: connection.propertyId,
        error: connection.lastError ?? '',
      },
      summary: `${nameOf.get(connection.propertyId) ?? ''}: the channel manager has failed for 30 minutes`,
      actorUserId: CHANNEL_ACTOR,
    }),
  );

  return failing.length;
};

/** Pushes what a push missed: each push sends only the nights that differ from what was sent. */
const queuePushes = (tx: Tx, orgId: string, live: Live[]) =>
  inOrder(
    live.filter((connection) => connection.status !== 'mapping'),
    (connection) => queuePush(tx, orgId, connection.id),
  );

const takeEach = async (orgId: string, links: Map<string, Link>, revisions: Revision[]) => {
  let taken = 0;

  await inOrder(revisions, async (revision) => {
    const link = links.get(revision.booking.externalPropertyId ?? '');

    // A property this organisation hasn't connected is someone else's to take: not acknowledged.
    if (!link) return;

    try {
      await takeRevision(link, revision);
      taken += 1;
    } catch (error) {
      logger.error(
        {
          err: error,
          orgId,
          connectionId: link.connectionId,
          revisionId: revision.booking.revisionId,
        },
        'Missed channel booking not taken',
      );
    }
  });

  return taken;
};

/** Keeps each connection's list of the OTAs the channel manager sells it on, for the Channels page. */
const refreshChannels = (orgId: string, account: Account, live: Live[]) =>
  inOrder(live, async (connection) => {
    try {
      const found = await ADAPTERS[connection.account.adapter].channels(
        account,
        connection.externalId,
      );

      const codes = new Set(found.filter((channel) => channel.active).map(({ code }) => code));

      await withOrg(orgId, (tx) =>
        tx
          .update(channelConnections)
          .set({ channels: [...codes].toSorted() })
          .where(eq(channelConnections.id, connection.id)),
      );
    } catch (error) {
      logger.warn({ err: error, orgId, connectionId: connection.id }, 'Channel list not refreshed');
    }
  });

/**
 * Pulls the bookings the webhooks missed: once per account, as the channel manager asks, then
 * hands each to the connection selling its property.
 */
const pullAccount = async (orgId: string, live: Live[]) => {
  const [first] = live;

  if (!first) return 0;

  const adapter = first.account.adapter;

  const account = await accountOf(orgId, first.account).catch((error: unknown) => {
    logger.warn({ err: error, orgId, adapter }, 'Missed channel bookings not pulled: no key');

    return null;
  });

  if (!account) return 0;

  await refreshChannels(orgId, account, live);

  const links = new Map(
    live.map((connection) => [
      connection.externalId,
      {
        orgId,
        connectionId: connection.id,
        propertyId: connection.propertyId,
        externalId: connection.externalId,
        adapter,
        account,
      },
    ]),
  );

  const ids = live.map((connection) => connection.id);

  try {
    const revisions = await ADAPTERS[adapter].feed(account);
    const taken = await takeEach(orgId, links, revisions);

    await withOrg(orgId, (tx) =>
      tx
        .update(channelConnections)
        .set({ pulledAt: new Date() })
        .where(inArray(channelConnections.id, ids)),
    );

    return taken;
  } catch (error) {
    const message = failureOf(error, 'bookings', 'Missed bookings were not pulled');

    await withOrg(orgId, (tx) =>
      inOrder(ids, (id) => logMessage(tx, orgId, id, { ...message, direction: 'in' })),
    );

    return 0;
  }
};

/** Empties payloads after 30 days and deletes the log after 90, as the privacy notice says. */
const forgetOld = async (tx: Tx) => {
  const payloadsBefore = new Date(Date.now() - KEEP_PAYLOADS_DAYS * DAY_MS);

  await tx
    .update(channelMessages)
    .set({ payload: null })
    .where(and(lt(channelMessages.createdAt, payloadsBefore), isNotNull(channelMessages.payload)));
  await tx
    .delete(channelMessages)
    .where(lt(channelMessages.createdAt, new Date(Date.now() - KEEP_MESSAGES_DAYS * DAY_MS)));
  await tx
    .update(channelBookings)
    .set({ raw: null })
    .where(and(lt(channelBookings.updatedAt, payloadsBefore), isNotNull(channelBookings.raw)));
};

/**
 * The channel_reconcile job, every 10 minutes: calls a connection failing after 30 minutes of
 * failed pushes, pushes what a push missed (and the nightly full push), pulls the bookings the
 * webhooks missed, and forgets old payloads. Returns the pushes queued and the bookings taken.
 */
export const reconcileChannels = async (orgId: string) => {
  const live = await withOrg(orgId, liveConnections);

  if (!live.length) return 0;

  const failing = await withOrg(orgId, async (tx) => {
    const flagged = await flagFailing(tx, orgId);

    await queuePushes(tx, orgId, live);
    await forgetOld(tx);

    return flagged;
  });

  const byAccount = Map.groupBy(live, (connection) => connection.account.id);
  let taken = 0;

  await inOrder(byAccount.values(), async (connections) => {
    taken += await pullAccount(orgId, connections);
  });

  if (failing) {
    await inOrder(new Set(live.map((connection) => connection.account.adapter)), (adapter) =>
      reportState(orgId, adapter),
    );
  }

  return live.filter((connection) => connection.status !== 'mapping').length + taken;
};
