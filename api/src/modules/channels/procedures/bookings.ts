import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { BOOKING_STATES, channelBookings } from '#/db/schema/channelBookings.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { fail } from '#/lib/errors.ts';
import { firstPageTotal, Page, pageOf, pageOutput } from '#/lib/pagination.ts';
import { daysBetween } from '#/lib/dates.ts';
import { reconcileBookings } from '../services/compare.ts';
import { Reconciliation } from '../types/reconcile.ts';
import { asked } from '../services/accounts.ts';
import { Day, Id } from '#/lib/validation.ts';
import { ofRecord, Within } from '#/modules/access/scope.ts';
import { callsCore, reads } from '#/orpc.ts';
import { loadConnection } from '../services/connections.ts';
import { bookingColumns, loadBooking } from '../services/revisions.ts';
import { applyStored, linkOf, retake } from '../services/take.ts';
import { OtaBooking, OtaBookingDetail } from '../types/bookings.ts';

const madeColumns = {
  id: reservations.id,
  number: reservations.number,
  status: reservations.status,
  roomTypeId: reservations.roomTypeId,
  roomId: reservations.roomId,
  checkIn: reservations.checkIn,
  checkOut: reservations.checkOut,
  totalAmount: reservations.totalAmount,
  currency: reservations.currency,
};

const detailOf = async (tx: Tx, id: string) => {
  const row = await loadBooking(tx, id);

  const made = await tx
    .select(madeColumns)
    .from(reservations)
    .where(eq(reservations.channelBookingId, id))
    .orderBy(asc(reservations.number));

  return { ...row, reservations: made };
};

const list = reads(PERMISSIONS.channelView)
  .use(ofRecord('connection', 'connectionId'))
  .route({
    summary: 'The bookings OTAs sent, newest first, with what stopped any that need attention',
  })
  .input(
    Page.extend({
      ...Within.shape,
      connectionId: Id,
      state: z.enum(BOOKING_STATES).optional(),
    }),
  )
  .output(pageOutput(OtaBooking))
  .handler(async ({ input, context: { tx } }) => {
    const query = tx
      .select(bookingColumns)
      .from(channelBookings)
      .where(
        and(
          eq(channelBookings.connectionId, input.connectionId),
          input.state ? eq(channelBookings.state, input.state) : undefined,
          input.cursor
            ? sql`(${channelBookings.createdAt}, ${channelBookings.id}) < (select b.created_at, b.id from pms_channel_bookings b where b.id = ${input.cursor})`
            : undefined,
        ),
      );

    const total = await firstPageTotal(tx, input.cursor, query);

    const rows = await query
      .orderBy(desc(channelBookings.createdAt), desc(channelBookings.id))
      .limit(input.limit + 1);

    return { ...pageOf(rows, input.limit), ...total };
  });

const get = reads(PERMISSIONS.channelView)
  .use(ofRecord('channelBooking'))
  .route({ summary: 'An OTA booking as the OTA sent it, and the reservations it made' })
  .input(Within.extend({ id: Id }))
  .output(OtaBookingDetail)
  .handler(({ input, context: { tx } }) => detailOf(tx, input.id));

const retry = callsCore(PERMISSIONS.channelManage)
  .use(ofRecord('channelBooking'))
  .route({
    summary:
      'Applies a booking that needs attention again, once what stopped it is fixed, such as a room type that was not mapped',
  })
  .input(Within.extend({ id: Id }))
  .output(OtaBookingDetail)
  .handler(async ({ input, context: { member } }) => {
    const { row, propertyId } = await withOrg(member.orgId, async (tx) => {
      const booking = await loadBooking(tx, input.id);
      const connection = await loadConnection(tx, booking.connectionId);

      return { row: booking, propertyId: connection.propertyId };
    });

    if (row.state !== 'needs_attention') {
      throw fail('WRONG_STATUS', `Booking ${row.otaReference || row.externalId} is ${row.state}`, {
        status: row.state,
      });
    }

    await applyStored({ orgId: member.orgId, connectionId: row.connectionId, propertyId }, row.id);

    return withOrg(member.orgId, (tx) => detailOf(tx, row.id));
  });

const reconcile = callsCore(PERMISSIONS.channelView)
  .use(ofRecord('connection', 'connectionId'))
  .route({ summary: 'Compare PMS and channel bookings by arrival date, up to 31 days inclusive' })
  .input(
    Within.extend({ connectionId: Id, from: Day, to: Day }).refine(
      ({ from, to }) => from <= to && daysBetween(from, to) < 31,
    ),
  )
  .output(Reconciliation)
  .handler(({ input: { connectionId, from, to }, context: { member } }) =>
    reconcileBookings(member.orgId, connectionId, { from, to }),
  );

const importRevision = callsCore(PERMISSIONS.channelManage)
  .use(ofRecord('connection', 'connectionId'))
  .route({ summary: 'Fetch and apply a missed channel booking revision' })
  .input(Within.extend({ connectionId: Id, revisionId: z.string().trim().min(1).max(100) }))
  .output(OtaBookingDetail)
  .handler(async ({ input, context: { member } }) => {
    const link = await linkOf(member.orgId, input.connectionId);

    if (!link) throw fail('NO_CHANNEL_ACCOUNT', 'Reconnect the channel manager');
    const id = await asked(retake(link, input.revisionId));

    return withOrg(member.orgId, (tx) => detailOf(tx, id));
  });

export const bookingProcedures = { list, get, retry, reconcile, importRevision };
