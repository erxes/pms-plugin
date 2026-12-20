import { ORPCError } from '@orpc/server';
import { and, arrayContains, eq, or } from 'drizzle-orm';
import { z } from 'zod';
import { CHANNEL_BOOKING_RETRY } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { type BookingIssue, channelBookings } from '#/db/schema/channelBookings.ts';
import { Id } from '#/lib/validation.ts';
import { logger } from '#/runtime/logger.ts';
import { type Account, ChannelError, type Revision } from '../adapter.ts';
import { ADAPTERS } from '../adapters.ts';
import { accountOf } from './accounts.ts';
import { applyBooking } from './apply.ts';
import { otaOf } from './booked.ts';
import { connectionAt } from './connections.ts';
import { channelMember } from './member.ts';
import { failureOf, logMessage } from './messages.ts';
import { bookerOf, loadBooking, type StoredBooking, storeRevision } from './revisions.ts';
import { summary } from '#/manifest/summaries.ts';

/** Where a revision goes: the connection that sells the property, and the key it sells with. */
export interface Link {
  orgId: string;
  connectionId: string;
  propertyId: string;
  /** The property's id in the channel manager. */
  externalId: string;
  adapter: keyof typeof ADAPTERS;
  account: Account;
}

/** What applying a stored booking needs: the connection, and the property it sells. */
export type Seller = Pick<Link, 'orgId' | 'connectionId' | 'propertyId'>;

/** The connection's link, or null when it was removed or its key is gone from the vault. */
export const linkOf = async (orgId: string, connectionId: string): Promise<Link | null> => {
  const found = await withOrg(orgId, (tx) => connectionAt(tx, connectionId));

  if (!found) return null;

  const account = await accountOf(orgId, found.account).catch((error: unknown) => {
    if (error instanceof ORPCError && error.code === 'NO_CHANNEL_ACCOUNT') return null;
    throw error;
  });

  if (!account) {
    logger.warn({ orgId, connectionId }, 'Channel booking skipped: the key is gone');

    return null;
  }

  return {
    orgId,
    connectionId,
    propertyId: found.connection.propertyId,
    externalId: found.connection.externalId,
    adapter: found.account.adapter,
    account,
  };
};

/** An error a member can fix: a mapping, a price, a full room. Anything else is a fault. */
const fixable = (error: unknown): error is ORPCError<string, unknown> =>
  error instanceof ORPCError && error.defined && error.status < 500;

const issueOf = (error: ORPCError<string, unknown>): BookingIssue => {
  const data = z.record(z.string(), z.unknown()).safeParse(error.data);

  return { code: error.code, message: error.message, ...(data.success ? { data: data.data } : {}) };
};

const nameOf = (row: StoredBooking) => row.otaReference || row.externalId;

/** Keeps a booking PMS could not apply for a member to fix and retry, and tells the hotel. */
const flag = async (tx: Tx, link: Seller, row: StoredBooking, issue: BookingIssue) => {
  const ota = otaOf(row.booking);

  await tx
    .update(channelBookings)
    .set({ state: 'needs_attention', issue })
    .where(eq(channelBookings.id, row.id));
  await publishEvent(tx, {
    orgId: link.orgId,
    propertyId: link.propertyId,
    type: 'pms.channel_booking.needs_attention',
    entityType: 'channel',
    entityId: link.connectionId,
    payload: {
      connectionId: link.connectionId,
      propertyId: link.propertyId,
      channelBookingId: row.id,
      ota,
      otaReference: row.otaReference,
      issue: issue.message,
    },
    summary: summary('Booking {{guest}} from {{ota}} needs attention', { guest: nameOf(row), ota }),
    dedupeKey: `needs_attention:${row.id}:${row.revisionId}`,
  });
  await logMessage(tx, link.orgId, link.connectionId, {
    direction: 'in',
    kind: 'bookings',
    result: 'warning',
    summary: `Booking ${nameOf(row)} needs attention`,
    error: issue.message,
  });
};

/**
 * Applies a stored booking's revision in a savepoint. When a member could fix what stopped it,
 * the booking is flagged instead and the error goes no further. Returns the booking's state.
 */
export const applyStored = async (link: Seller, id: string, expectedRevision?: string) => {
  const stored = await withOrg(link.orgId, (tx) => loadBooking(tx, id));

  if (expectedRevision && stored.revisionId !== expectedRevision) return stored.state;
  const booker = await bookerOf(link.orgId, stored);
  const member = await channelMember(link.orgId);

  return withOrg(link.orgId, async (tx) => {
    const row = await loadBooking(tx, id, true);

    if (row.revisionId !== stored.revisionId || row.state === 'applied') return row.state;

    try {
      await tx.transaction((inner) =>
        applyBooking(inner, member, { row, propertyId: link.propertyId, booker }),
      );
    } catch (error) {
      if (!fixable(error)) throw error;
      await flag(tx, link, row, issueOf(error));

      return 'needs_attention' as const;
    }

    await tx
      .update(channelBookings)
      .set({ state: 'applied', issue: null, appliedAt: new Date() })
      .where(eq(channelBookings.id, row.id));
    await logMessage(tx, link.orgId, link.connectionId, {
      direction: 'in',
      kind: 'bookings',
      result: 'ok',
      summary: `Booking ${nameOf(row)} ${row.status === 'new' ? 'booked' : row.status}`,
    });

    return 'applied' as const;
  });
};

/** Tells the channel manager PMS has the revision. A failure only logs: the revision repeats. */
const acknowledge = async (link: Link, revisionId: string) => {
  try {
    await ADAPTERS[link.adapter].ack(link.account, revisionId);
  } catch (error) {
    const message = failureOf(error, 'ack', `Revision ${revisionId} was not acknowledged`);

    await withOrg(link.orgId, (tx) => logMessage(tx, link.orgId, link.connectionId, message));
  }
};

/**
 * Takes one booking revision in: stores it, applies it when it is the booking's newest, then
 * acknowledges it. Stored first, so a guest's contact, masked once acknowledged, is kept.
 */
export const takeRevision = async (link: Link, revision: Revision) => {
  const stored = await withOrg(link.orgId, (tx) =>
    storeRevision(tx, link.orgId, link.connectionId, revision),
  );

  if (stored.revisionId === revision.booking.revisionId && stored.state === 'received') {
    await applyStored(link, stored.id, revision.booking.revisionId);
  }

  await acknowledge(link, revision.booking.revisionId);
};

/** Fetches a revision from the channel manager, refusing one for another property. */
const fetchRevision = async (link: Link, revisionId: string) => {
  const revision = await ADAPTERS[link.adapter].revision(link.account, revisionId);

  if (revision.booking.externalPropertyId !== link.externalId) {
    throw new ChannelError(`Revision ${revisionId} is for another property`, 'refused');
  }

  return revision;
};

/**
 * Takes a revision in again at a member's request: a booking PMS missed, or one it gave up on.
 * Unlike a delivery, a booking that needs attention is applied again. The stored booking's id.
 */
export const retake = async (link: Link, revisionId: string) => {
  const revision = await fetchRevision(link, revisionId);

  const stored = await withOrg(link.orgId, (tx) =>
    storeRevision(tx, link.orgId, link.connectionId, revision),
  );

  if (stored.revisionId === revision.booking.revisionId && stored.state !== 'applied') {
    await applyStored(link, stored.id, revision.booking.revisionId);
  }

  await acknowledge(link, revision.booking.revisionId);

  return stored.id;
};

const BookingJob = z.object({ connectionId: Id, revisionId: z.string().trim().min(1).max(100) });

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * The channel_booking job: fetches the revision a webhook named and takes it in. A channel
 * manager that is down throws, so core runs the job again with a growing wait; on the last
 * attempt the revision is logged dead for a member to retry. A refusal is logged and dropped.
 */
export const takeBooking = async (orgId: string, payload: Record<string, unknown>, attempt = 1) => {
  const job = BookingJob.parse(payload);
  const link = await linkOf(orgId, job.connectionId);

  if (!link) return 0;

  const applied = () =>
    withOrg(orgId, (tx) =>
      tx.$count(
        channelBookings,
        and(
          eq(channelBookings.connectionId, link.connectionId),
          or(
            and(
              eq(channelBookings.revisionId, job.revisionId),
              eq(channelBookings.state, 'applied'),
            ),
            arrayContains(channelBookings.previousAppliedIds, [job.revisionId]),
          ),
        ),
      ),
    );

  if (attempt > 1 && (await applied())) return 0;

  try {
    await takeRevision(link, await fetchRevision(link, job.revisionId));

    return 1;
  } catch (error) {
    const again = !(error instanceof ChannelError) || error.result === 'retry';

    if (again && attempt < CHANNEL_BOOKING_RETRY.attempts) throw error;

    if (await applied()) {
      logger.info(
        { err: error, revisionId: job.revisionId },
        'Booking already applied during retry',
      );

      return 0;
    }

    const message = again
      ? {
          kind: 'bookings' as const,
          result: 'dead' as const,
          summary: `Revision ${job.revisionId} was not taken after ${attempt} tries`,
          error: errorText(error),
        }
      : failureOf(error, 'bookings', `Revision ${job.revisionId} was not taken`);

    await withOrg(orgId, (tx) =>
      logMessage(tx, orgId, link.connectionId, {
        ...message,
        direction: 'in',
        externalId: job.revisionId,
      }),
    );

    return 0;
  }
};
