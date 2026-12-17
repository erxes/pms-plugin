import type { PluginMember } from '@erxes/plugin-sdk';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { fail } from '#/lib/errors.ts';
import { inOrder } from '#/lib/sequence.ts';
import { type Linked, saveLinks } from '#/modules/guests/link.ts';
import { loadProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import { reservationColumns } from '#/modules/reservations/models/model.ts';
import {
  bookRoom,
  changeRoom,
  type ChannelRoom,
  type Held,
  otaOf,
  roomKey,
  type Sale,
} from './booked.ts';
import { cancelBooking, cancelRoom } from './cancelled.ts';
import type { StoredBooking } from './revisions.ts';

/** The reservations a channel booking made, locked while its revision is applied. */
const heldBy = (tx: Tx, bookingId: string): Promise<Held[]> =>
  tx
    .select({ ...reservationColumns, key: reservations.idempotencyKey })
    .from(reservations)
    .where(eq(reservations.channelBookingId, bookingId))
    .orderBy(asc(reservations.number))
    .for('update');

/** A booking of several rooms is a group, named by the OTA's reference. */
const groupOf = (row: StoredBooking, held: Held[]) =>
  Math.max(row.booking.rooms.length, held.length) > 1
    ? { id: row.id, name: `${otaOf(row.booking)} ${row.booking.otaReference}`.trim() }
    : { id: null, name: '' };

/**
 * Pairs each OTA room with the reservation it made. A room is found by its key first; a revision
 * that renames its rooms (Channex does on every CRS edit) takes the live reservations left over,
 * in order, so the guest keeps one reservation number, folio and room.
 */
export const pairRooms = <Kept extends Pick<Held, 'id' | 'key' | 'status'>>(
  connectionId: string,
  rooms: ChannelRoom[],
  held: Kept[],
) => {
  const keyed = new Map(held.map((one) => [one.key, one]));
  const byKey = rooms.map((room) => keyed.get(roomKey(connectionId, room)));
  const taken = new Set(byKey.flatMap((one) => (one ? [one.id] : [])));
  const spare = held.filter((one) => !taken.has(one.id) && one.status !== 'cancelled');

  return rooms.map((room, index) => ({
    room,
    reservation: byKey[index] ?? (room.cancelled ? undefined : spare.shift()),
  }));
};

type Pair = ReturnType<typeof pairRooms<Held>>[number];

/** Applies one room of a live booking: books it, changes its reservation or cancels it. */
const applyRoom = async (tx: Tx, sale: Sale, { room, reservation }: Pair) => {
  if (room.cancelled) {
    if (reservation) await cancelRoom(tx, sale, reservation, 0);

    return;
  }

  if (!reservation) {
    await bookRoom(tx, sale, room);

    return;
  }

  const key = roomKey(sale.connectionId, room);

  if (reservation.key !== key) {
    await tx
      .update(reservations)
      .set({ idempotencyKey: key })
      .where(eq(reservations.id, reservation.id));
  }

  await changeRoom(tx, sale, { ...reservation, key }, room);
};

interface Applied {
  row: StoredBooking;
  propertyId: string;
  booker: Linked | null;
}

/**
 * Makes PMS hold what a booking's newest revision says: one confirmed reservation per OTA room,
 * at the OTA's price and on its terms. A room the revision no longer lists is cancelled.
 */
export const applyBooking = async (tx: Tx, member: PluginMember, applied: Applied) => {
  if (!member.canChange()) throw fail('READ_ONLY', 'Read-only: this plugin left your plan');

  const { row, booker } = applied;
  const { booking } = row;
  const property = await loadProperty(tx, applied.propertyId, 'share');

  if (booking.currency !== property.currency) {
    throw fail(
      'CURRENCY_MISMATCH',
      `The booking is in ${booking.currency}, the property sells in ${property.currency}`,
      { currency: booking.currency },
    );
  }

  const held = await heldBy(tx, row.id);

  const sale: Sale = {
    member,
    connectionId: row.connectionId,
    property,
    rules: await rulesFor(tx, property),
    bookingId: row.id,
    booking,
    booker,
    group: groupOf(row, held),
  };

  if (booker) await saveLinks(tx, member.orgId, [booker]);

  if (booking.status === 'cancelled') {
    await cancelBooking(tx, sale, held);

    return;
  }

  const pairs = pairRooms(row.connectionId, booking.rooms, held);

  await inOrder(pairs, (pair) => applyRoom(tx, sale, pair));

  const listed = new Set(pairs.flatMap((pair) => (pair.reservation ? [pair.reservation.id] : [])));
  const dropped = booking.rooms.length ? held.filter((one) => !listed.has(one.id)) : [];

  await inOrder(dropped, (reservation) => cancelRoom(tx, sale, reservation, 0));

  if (sale.group.id) {
    await tx
      .update(reservations)
      .set({ groupId: sale.group.id, groupName: sale.group.name })
      .where(and(eq(reservations.channelBookingId, row.id), isNull(reservations.groupId)));
  }
};
