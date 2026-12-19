import { ORPCError } from '@orpc/server';
import { and, eq, sql } from 'drizzle-orm';
import { type Tx, withOrg } from '#/db/client.ts';
import { channelBookings } from '#/db/schema/channelBookings.ts';
import { found } from '#/lib/errors.ts';
import { Email } from '#/lib/validation.ts';
import { customerOf, getCustomer, type Linked } from '#/modules/guests/link.ts';
import { logger } from '#/runtime/logger.ts';
import type { Revision } from '../adapter.ts';

export const bookingColumns = {
  id: channelBookings.id,
  connectionId: channelBookings.connectionId,
  externalId: channelBookings.externalId,
  revisionId: channelBookings.revisionId,
  revisedAt: channelBookings.revisedAt,
  ota: channelBookings.ota,
  otaReference: channelBookings.otaReference,
  status: channelBookings.status,
  state: channelBookings.state,
  issue: channelBookings.issue,
  booking: channelBookings.booking,
  customerId: channelBookings.customerId,
  appliedAt: channelBookings.appliedAt,
  createdAt: channelBookings.createdAt,
  updatedAt: channelBookings.updatedAt,
};

export type StoredBooking = Awaited<ReturnType<typeof loadBooking>>;

export const loadBooking = async (tx: Tx, id: string, lock = false) => {
  const query = tx.select(bookingColumns).from(channelBookings).where(eq(channelBookings.id, id));
  const [row] = lock ? await query.for('update') : await query;

  return found(row, 'channel_booking');
};

/**
 * Keeps the newest revision of a booking. One that is older than the stored one changes nothing,
 * since webhooks arrive in any order; the stored row comes back either way.
 */
export const storeRevision = async (
  tx: Tx,
  orgId: string,
  connectionId: string,
  { booking, raw }: Revision,
) => {
  const values = {
    revisionId: booking.revisionId,
    revisedAt: new Date(booking.revisedAt),
    ota: booking.ota,
    otaReference: booking.otaReference,
    status: booking.status,
    state: 'received' as const,
    issue: null,
    booking,
    raw,
    appliedAt: null,
  };

  const [saved] = await tx
    .insert(channelBookings)
    .values({ orgId, connectionId, externalId: booking.externalId, ...values })
    .onConflictDoUpdate({
      target: [channelBookings.orgId, channelBookings.connectionId, channelBookings.externalId],
      set: {
        ...values,
        previousAppliedIds: sql`case when ${channelBookings.state} = 'applied'
          then array_append(${channelBookings.previousAppliedIds}, ${channelBookings.revisionId})
          else ${channelBookings.previousAppliedIds} end`,
      },
      setWhere: sql`${channelBookings.revisedAt} < excluded.revised_at`,
    })
    .returning(bookingColumns);

  if (saved) return saved;

  const [kept] = await tx
    .select(bookingColumns)
    .from(channelBookings)
    .where(
      and(
        eq(channelBookings.connectionId, connectionId),
        eq(channelBookings.externalId, booking.externalId),
      ),
    );

  if (!kept) throw new ORPCError('NOT_FOUND', { message: 'Channel booking not found' });

  return kept;
};

/** An OTA's contact detail core would refuse is left out instead. */
const contactOf = (guest: StoredBooking['booking']['guest']) => ({
  email: Email.safeParse(guest.email).success ? guest.email : '',
  phone: guest.phone.length >= 3 && guest.phone.length <= 40 ? guest.phone : '',
});

const findBooker = async (orgId: string, row: StoredBooking): Promise<Linked | null> => {
  if (row.customerId) {
    const customer = await getCustomer(orgId, row.customerId);

    return { customerId: customer.id, customer, own: {} };
  }

  const { firstName, lastName } = row.booking.guest;
  const first = (firstName || lastName).slice(0, 100);

  if (!first) return null;

  const customer = await customerOf(orgId, {
    firstName: first,
    lastName: firstName ? lastName.slice(0, 100) : '',
    ...contactOf(row.booking.guest),
  });

  await withOrg(orgId, (tx) =>
    tx
      .update(channelBookings)
      .set({ customerId: customer.id })
      .where(eq(channelBookings.id, row.id)),
  );

  return { customerId: customer.id, customer, own: {} };
};

/**
 * The guest who booked, as core's customer: made once and kept on the row, so a retry makes no
 * second one. A booking core can't take a customer for still applies, without one.
 */
export const bookerOf = (orgId: string, row: StoredBooking) =>
  findBooker(orgId, row).catch((error: unknown) => {
    if (!(error instanceof ORPCError) || error.status >= 500) throw error;

    logger.warn(
      { orgId, channelBookingId: row.id, code: error.code, error: error.message },
      'Channel booking has no customer',
    );

    return null;
  });
