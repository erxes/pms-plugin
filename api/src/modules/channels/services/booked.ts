import type { PluginMember } from '@erxes/plugin-sdk';
import { and, asc, eq, isNotNull } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import type { ChannelBooking } from '#/db/schema/channelBookings.ts';
import { channelRateMaps, channelRoomMaps } from '#/db/schema/channels.ts';
import { ratePlans } from '#/db/schema/rates.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { nightsOf } from '#/lib/dates.ts';
import { fail, found, isConflict } from '#/lib/errors.ts';
import { openFolio } from '#/modules/folios/models/model.ts';
import type { Linked } from '#/modules/guests/link.ts';
import { assertRoomFree } from '#/modules/inventory/availability.ts';
import { oversoldNights } from '#/modules/inventory/queries/oversold.ts';
import type { PropertyRow, Rules } from '#/modules/properties/procedures/properties.ts';
import { loadRatePlan } from '#/modules/rates/services/quote.ts';
import {
  assertBefore,
  reservationColumns,
  type ReservationRow,
} from '#/modules/reservations/models/model.ts';
import { nextReservationNumber } from '#/modules/reservations/services/number.ts';
import { linkGuests } from '#/modules/reservations/services/party.ts';
import {
  announceCreated,
  announceUpdated,
  placeOf,
} from '#/modules/reservations/services/place.ts';
import { setPrice, spread } from '#/modules/reservations/services/setPrice.ts';
import { loadRoom } from '#/modules/rooms/services/status.ts';
import { settleOta } from './prepaid.ts';
import { reservationChange, summary } from '#/manifest/summaries.ts';

export type ChannelRoom = ChannelBooking['rooms'][number];

/** One booking revision being applied: whose it is, where it goes and who booked it. */
export interface Sale {
  member: PluginMember;
  connectionId: string;
  property: PropertyRow;
  rules: Rules;
  /** The stored channel booking. */
  bookingId: string;
  booking: ChannelBooking;
  booker: Linked | null;
  group: { id: string | null; name: string };
}

/** A reservation a channel booking made, with the key that names its OTA room. */
export type Held = ReservationRow & { key: string | null };

/** Names an OTA room's reservation, so a revision sent twice books it once. */
export const roomKey = (connectionId: string, room: ChannelRoom) =>
  `channel:${connectionId}:${room.externalId}`;

export const otaOf = (booking: ChannelBooking) => booking.otaName || booking.ota || 'the OTA';

const MAPPED = { roomTypeId: channelRateMaps.roomTypeId, ratePlanId: channelRateMaps.ratePlanId };

/** The room type and rate plan an OTA room sells: its rate's map, else its room's base plan. */
const mappedRate = async (tx: Tx, connectionId: string, room: ChannelRoom) => {
  if (room.ratePlanExternalId) {
    const [rate] = await tx
      .select(MAPPED)
      .from(channelRateMaps)
      .where(
        and(
          eq(channelRateMaps.connectionId, connectionId),
          eq(channelRateMaps.externalId, room.ratePlanExternalId),
        ),
      );

    if (rate) return rate;
    throw fail('NOT_MAPPED', `The OTA's rate ${room.ratePlanExternalId} is not mapped`);
  }

  const [rate] = room.roomTypeExternalId
    ? await tx
        .select(MAPPED)
        .from(channelRateMaps)
        .innerJoin(
          channelRoomMaps,
          and(
            eq(channelRoomMaps.connectionId, channelRateMaps.connectionId),
            eq(channelRoomMaps.roomTypeId, channelRateMaps.roomTypeId),
          ),
        )
        .innerJoin(ratePlans, eq(ratePlans.id, channelRateMaps.ratePlanId))
        .where(
          and(
            eq(channelRateMaps.connectionId, connectionId),
            eq(channelRoomMaps.externalId, room.roomTypeExternalId),
          ),
        )
        // Maps are saved together, so their own times tie: the plan the others derive from
        // goes first, then the oldest plan, then a fixed order.
        .orderBy(isNotNull(ratePlans.parentId), asc(ratePlans.createdAt), asc(ratePlans.id))
        .limit(1)
    : [];

  if (rate) return rate;
  throw fail('NOT_MAPPED', `The OTA's room ${room.roomTypeExternalId ?? ''} is not mapped`);
};

/** The OTA's nightly amounts when they add up to the room's amount, else that amount spread. */
const nightsSold = (room: ChannelRoom) => {
  const days = nightsOf(room.checkIn, room.checkOut);
  const given = new Map(room.nights.map((night) => [night.date, night.amount]));
  const sum = room.nights.reduce((total, night) => total + night.amount, 0);
  const amount = room.amount || sum;

  if (days.every((day) => given.has(day)) && sum === amount) {
    return days.map((date) => ({ date, amount: given.get(date) ?? 0 }));
  }

  return spread(amount, days);
};

/** What PMS stores for an OTA room: where it goes and the price the OTA sold it at. */
const soldAs = async (tx: Tx, sale: Sale, room: ChannelRoom) => {
  if (room.checkOut <= room.checkIn) {
    throw fail('CHECK_OUT_BEFORE_CHECK_IN', 'Check-out must be after check-in');
  }

  const rate = await mappedRate(tx, sale.connectionId, room);
  const plan = await loadRatePlan(tx, rate.ratePlanId);

  const price = setPrice(plan, {
    nights: nightsSold(room),
    discount: 0,
    quotedAt: new Date(sale.booking.revisedAt),
  });

  return {
    stay: {
      roomTypeId: rate.roomTypeId,
      ratePlanId: plan.id,
      checkIn: room.checkIn,
      checkOut: room.checkOut,
      adults: Math.max(1, room.adults),
      children: room.children,
      price,
      totalAmount: price.total,
    },
    plan,
  };
};

/** Posts what the OTA collected for a reservation it prepaid, so the folio shows it paid. */
const collect = (tx: Tx, sale: Sale, reservation: ReservationRow, amount: number) =>
  sale.booking.prepaid
    ? settleOta(tx, sale.member, {
        reservationId: reservation.id,
        amount,
        key: `${sale.booking.revisionId}:${reservation.id}`,
        reference: sale.booking.otaReference,
        reason: `Changed on ${otaOf(sale.booking)}`,
      })
    : Promise.resolve();

/** Tells the hotel an OTA booking took more rooms than a night has. It never refuses one. */
const reportOversold = async (tx: Tx, sale: Sale, reservation: ReservationRow) => {
  const nights = await oversoldNights(tx, {
    propertyId: reservation.propertyId,
    from: reservation.checkIn,
    to: reservation.checkOut,
    roomTypeIds: [reservation.roomTypeId],
  });

  if (!nights.length) return;

  await publishEvent(tx, {
    orgId: sale.member.orgId,
    propertyId: reservation.propertyId,
    type: 'pms.inventory.oversold',
    entityType: 'reservation',
    entityId: reservation.id,
    customerId: reservation.customerId,
    payload: {
      propertyId: reservation.propertyId,
      roomTypeId: reservation.roomTypeId,
      reservationId: reservation.id,
      number: reservation.number,
      ota: otaOf(sale.booking),
      nights: nights.map((night) => night.night),
      short: Math.max(...nights.map((night) => night.short)),
    },
    summary: summary('Reservation {{number}} from {{ota}} overbooked {{nights}} night(s)', {
      number: reservation.number,
      ota: otaOf(sale.booking),
      nights: nights.length,
    }),
    actorUserId: sale.member.userId,
  });
};

/** Books an OTA room: a confirmed reservation at the OTA's price, its folio and its guest. */
export const bookRoom = async (tx: Tx, sale: Sale, room: ChannelRoom) => {
  const { member, property, booking } = sale;
  const { stay, plan } = await soldAs(tx, sale, room);

  await placeOf(tx, { propertyId: property.id, roomTypeId: stay.roomTypeId, roomId: null });

  const [saved] = await tx
    .insert(reservations)
    .values({
      ...stay,
      orgId: member.orgId,
      number: await nextReservationNumber(tx, { propertyId: property.id }),
      propertyId: property.id,
      groupId: sale.group.id,
      groupName: sale.group.name,
      channel: 'ota',
      customerId: sale.booker?.customerId ?? null,
      status: 'confirmed',
      currency: property.currency,
      depositAmount: 0,
      cancellationPolicy: plan.cancellationPolicy.length
        ? plan.cancellationPolicy
        : sale.rules.cancellationPolicy,
      specialRequests: booking.notes,
      externalReference: booking.otaReference || null,
      channelBookingId: sale.bookingId,
      idempotencyKey: roomKey(sale.connectionId, room),
      confirmedAt: new Date(),
      createdBy: member.userId,
    })
    .returning(reservationColumns);

  const reservation = found(saved, 'reservation');

  await linkGuests(tx, member, {
    reservationId: reservation.id,
    guests: sale.booker ? [sale.booker] : [],
    hasPrimary: false,
  });
  await openFolio(tx, member, reservation, reservation.id);
  await collect(tx, sale, reservation, reservation.totalAmount);
  await announceCreated(tx, member, reservation);
  await reportOversold(tx, sale, reservation);
};

type Stay = Pick<ReservationRow, 'roomTypeId' | 'checkIn' | 'checkOut'>;

/** The room a changed stay keeps: its own, while it is the same type and still free. */
const keptRoom = async (tx: Tx, held: Held, stay: Stay) => {
  if (!held.roomId || held.roomTypeId !== stay.roomTypeId) return null;

  const room = await loadRoom(tx, held.roomId);

  try {
    await assertRoomFree(tx, {
      room,
      checkIn: stay.checkIn,
      checkOut: stay.checkOut,
      originalCheckIn: held.checkIn,
      exceptReservationId: held.id,
    });

    return room.id;
  } catch (error) {
    if (isConflict(error) && (error.code === 'ROOM_TAKEN' || error.code === 'ROOM_BLOCKED')) {
      return null;
    }

    throw error;
  }
};

const SAME = ['roomTypeId', 'ratePlanId', 'checkIn', 'checkOut', 'adults', 'children'] as const;

/** Makes a reservation match its OTA room's new revision. An unchanged room is left alone. */
export const changeRoom = async (tx: Tx, sale: Sale, held: Held, room: ChannelRoom) => {
  const { stay } = await soldAs(tx, sale, room);
  const same = SAME.every((field) => held[field] === stay[field]);

  if (same && held.totalAmount === stay.totalAmount) return;

  assertBefore(held, ['pending', 'confirmed']);

  const roomId = await keptRoom(tx, held, stay);

  await placeOf(tx, { propertyId: held.propertyId, roomTypeId: stay.roomTypeId, roomId });

  const [saved] = await tx
    .update(reservations)
    .set({ ...stay, roomId })
    .where(eq(reservations.id, held.id))
    .returning(reservationColumns);

  const after = found(saved, 'reservation');
  const moved = held.checkIn !== stay.checkIn || held.checkOut !== stay.checkOut;

  await announceUpdated(tx, sale.member, {
    before: held,
    after,
    what: reservationChange(
      moved || held.roomTypeId !== stay.roomTypeId ? 'stay changed' : 'details changed',
      {},
    ),
  });
  await collect(tx, sale, after, after.totalAmount);
  await reportOversold(tx, sale, after);
};
