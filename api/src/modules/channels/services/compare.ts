import { and, between, eq, inArray, or } from 'drizzle-orm';
import { type Tx, withOrg } from '#/db/client.ts';
import { type ChannelBooking, channelBookings } from '#/db/schema/channelBookings.ts';
import { channelRateMaps, channelRoomMaps } from '#/db/schema/channels.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { inOrder } from '#/lib/sequence.ts';
import { fail } from '#/lib/errors.ts';
import { ADAPTERS } from '../adapters.ts';
import type { Difference, Side } from '../types/reconcile.ts';
import { asked } from './accounts.ts';
import { pairRooms } from './apply.ts';
import { type ChannelRoom, otaOf } from './booked.ts';
import { linkOf } from './take.ts';

interface Range {
  from: string;
  to: string;
}

/**
 * The connection's reservations PMS made from OTA bookings: those of the bookings the channel
 * manager listed, and those arriving in the range.
 */
const keptFor = (tx: Tx, connectionId: string, externalIds: string[], range: Range) =>
  tx
    .select({
      id: reservations.id,
      number: reservations.number,
      status: reservations.status,
      checkIn: reservations.checkIn,
      checkOut: reservations.checkOut,
      roomTypeId: reservations.roomTypeId,
      totalAmount: reservations.totalAmount,
      currency: reservations.currency,
      key: reservations.idempotencyKey,
      channelBookingId: channelBookings.id,
      externalId: channelBookings.externalId,
      otaReference: channelBookings.otaReference,
      booking: channelBookings.booking,
    })
    .from(reservations)
    .innerJoin(channelBookings, eq(channelBookings.id, reservations.channelBookingId))
    .where(
      and(
        eq(channelBookings.connectionId, connectionId),
        or(
          inArray(channelBookings.externalId, externalIds),
          inArray(
            channelBookings.id,
            tx
              .select({ id: reservations.channelBookingId })
              .from(reservations)
              .where(between(reservations.checkIn, range.from, range.to)),
          ),
        ),
      ),
    )
    .orderBy(reservations.number);

type Kept = Awaited<ReturnType<typeof keptFor>>[number];

/** What PMS knows for the comparison: its reservations, stored bookings and room type maps. */
const pmsView = (orgId: string, connectionId: string, externalIds: string[], range: Range) =>
  withOrg(orgId, async (tx) => {
    const kept = await keptFor(tx, connectionId, externalIds, range);

    const stored = await tx
      .select({ id: channelBookings.id, externalId: channelBookings.externalId })
      .from(channelBookings)
      .where(
        and(
          eq(channelBookings.connectionId, connectionId),
          inArray(channelBookings.externalId, externalIds),
        ),
      );

    const rooms = await tx
      .select({ externalId: channelRoomMaps.externalId, roomTypeId: channelRoomMaps.roomTypeId })
      .from(channelRoomMaps)
      .where(eq(channelRoomMaps.connectionId, connectionId));

    const rates = await tx
      .select({ externalId: channelRateMaps.externalId, roomTypeId: channelRateMaps.roomTypeId })
      .from(channelRateMaps)
      .where(eq(channelRateMaps.connectionId, connectionId));

    return {
      kept: Map.groupBy(kept, (row) => row.externalId),
      stored: new Map(stored.map((row) => [row.externalId, row.id])),
      roomTypes: new Map(rooms.map((row) => [row.externalId, row.roomTypeId])),
      rateTypes: new Map(rates.map((row) => [row.externalId, row.roomTypeId])),
    };
  });

type View = Awaited<ReturnType<typeof pmsView>>;

const live = (row: Pick<Kept, 'status'>) => row.status !== 'cancelled';

const pmsSide = (row: Kept): Side => ({
  checkIn: row.checkIn,
  checkOut: row.checkOut,
  roomTypeId: row.roomTypeId,
  amount: row.totalAmount,
  currency: row.currency,
  cancelled: !live(row),
});

/** The room's amount: the OTA's total, else its nights added up. */
const amountOf = (room: ChannelRoom) =>
  room.amount || room.nights.reduce((total, night) => total + night.amount, 0);

const channelSide = (view: View, booking: ChannelBooking, room: ChannelRoom): Side => ({
  checkIn: room.checkIn,
  checkOut: room.checkOut,
  roomTypeId:
    (room.ratePlanExternalId
      ? view.rateTypes.get(room.ratePlanExternalId)
      : view.roomTypes.get(room.roomTypeExternalId ?? '')) ?? null,
  amount: amountOf(room),
  currency: booking.currency,
  cancelled: room.cancelled || booking.status === 'cancelled',
});

type Kind = Difference['kind'];

/** The differences between one OTA room and the reservation it made. */
const roomDifferences = (pms: Side, channel: Side): Kind[] => [
  ...(pms.checkIn !== channel.checkIn || pms.checkOut !== channel.checkOut
    ? (['dates'] as const)
    : []),
  ...(channel.roomTypeId !== null && pms.roomTypeId !== channel.roomTypeId
    ? (['room'] as const)
    : []),
  ...(pms.currency !== channel.currency || pms.amount !== channel.amount
    ? (['amount'] as const)
    : []),
];

/** How PMS's reservations of one listed booking differ from the channel manager's rooms. */
const bookingDifferences = (
  view: View,
  connectionId: string,
  booking: ChannelBooking,
): Difference[] => {
  const kept = view.kept.get(booking.externalId) ?? [];

  const of = (kind: Kind, row: Kept | undefined, room: ChannelRoom | undefined): Difference => ({
    kind,
    externalId: booking.externalId,
    otaReference: booking.otaReference,
    ota: otaOf(booking),
    revisionId: booking.revisionId,
    channelBookingId: view.stored.get(booking.externalId) ?? row?.channelBookingId ?? null,
    reservationId: row?.id ?? null,
    reservationNumber: row?.number ?? null,
    pms: row ? pmsSide(row) : null,
    channel: room ? channelSide(view, booking, room) : null,
  });

  const [first] = booking.rooms;
  const pairs = pairRooms(connectionId, booking.rooms, kept);

  if (booking.status === 'cancelled') {
    return kept
      .filter(live)
      .map((row) =>
        of(
          'cancelled_in_channel',
          row,
          pairs.find((pair) => pair.reservation?.id === row.id)?.room,
        ),
      );
  }

  if (kept.length === 0) return [of('missing_in_pms', undefined, first)];

  const paired = new Set(pairs.flatMap(({ reservation }) => (reservation ? [reservation.id] : [])));

  const differences = pairs.flatMap(({ room, reservation }): Difference[] => {
    if (room.cancelled) {
      return reservation && live(reservation)
        ? [of('cancelled_in_channel', reservation, room)]
        : [];
    }

    if (!reservation) return [of('missing_in_pms', undefined, room)];

    if (!live(reservation)) return [of('cancelled_in_pms', reservation, room)];

    return roomDifferences(pmsSide(reservation), channelSide(view, booking, room)).map((kind) =>
      of(kind, reservation, room),
    );
  });

  const unpaired = kept.filter((row) => live(row) && !paired.has(row.id));

  return [...differences, ...unpaired.map((row) => of('missing_in_channel', row, undefined))];
};

/** A reservation from an OTA booking the channel manager no longer lists. */
const unlisted = (row: Kept): Difference => ({
  kind: 'missing_in_channel',
  externalId: row.externalId,
  otaReference: row.otaReference,
  ota: otaOf(row.booking),
  revisionId: null,
  channelBookingId: row.channelBookingId,
  reservationId: row.id,
  reservationNumber: row.number,
  pms: pmsSide(row),
  channel: null,
});

/**
 * Compares the bookings the channel manager has for the connection's property, arriving in the
 * range, with the reservations PMS made from them. Each difference names the reservation.
 */
export const reconcileBookings = async (orgId: string, connectionId: string, range: Range) => {
  const link = await linkOf(orgId, connectionId);

  if (!link) {
    throw fail('NO_CHANNEL_ACCOUNT', 'The channel manager’s API key is gone: save it again');
  }

  const listed = await asked(ADAPTERS[link.adapter].bookings(link.account, link.externalId, range));
  const externalIds = listed.map(({ booking }) => booking.externalId);
  const view = await pmsView(orgId, connectionId, externalIds, range);
  const known = new Set(externalIds);

  const missing: Difference[] = [];
  await inOrder(view.kept, async ([externalId, rows]) => {
    if (known.has(externalId) || !rows.some(live)) return;
    const current = await asked(ADAPTERS[link.adapter].booking(link.account, externalId));

    if (
      current?.booking.externalPropertyId === link.externalId &&
      current.booking.externalId === externalId
    ) {
      missing.push(...bookingDifferences(view, connectionId, current.booking));
    } else {
      missing.push(
        ...rows
          .filter((row) => live(row) && row.checkIn >= range.from && row.checkIn <= range.to)
          .map(unlisted),
      );
    }
  });

  return {
    ...range,
    checked: listed.length,
    differences: [
      ...listed.flatMap(({ booking }) => bookingDifferences(view, connectionId, booking)),
      ...missing,
    ],
  };
};
