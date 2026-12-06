import { and, asc, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { checks } from '#/db/schema/checks.ts';
import { customers } from '#/db/schema/customers.ts';
import { folios } from '#/db/schema/folios.ts';
import { housekeepingTasks, maintenanceOrders } from '#/db/schema/operations.ts';
import { rooms } from '#/db/schema/property.ts';
import { reservationGuests, reservations, stays } from '#/db/schema/reservations.ts';
import { serviceOrders } from '#/db/schema/services.ts';
import { tableBookings } from '#/db/schema/tableBookings.ts';
import type { NoteSubject } from '../models/model.ts';

/**
 * A record whose notes another record's panel shows, named by what it is to it, with its label:
 * the reservation number, group name, room number or guest name.
 */
export type Related = {
  type: 'reservation' | 'group' | 'room' | 'guest';
  id: string;
  label: string;
};

const room = (id: string | null, label: string | null): Related[] =>
  id ? [{ type: 'room', id, label: label ?? '' }] : [];

/**
 * Each reservation in `ids` (itself first when `withReservation`), then its group, the room it
 * holds (the stay's while in house) and its guests, in two queries for all of them.
 */
const chainsOf = async (tx: Tx, ids: string[], withReservation: boolean): Promise<Related[]> => {
  if (ids.length === 0) return [];

  const booked = await tx
    .select({
      id: reservations.id,
      number: reservations.number,
      groupId: reservations.groupId,
      groupName: reservations.groupName,
      roomId: rooms.id,
      roomNumber: rooms.number,
    })
    .from(reservations)
    .leftJoin(stays, and(eq(stays.reservationId, reservations.id), eq(stays.status, 'in_house')))
    .leftJoin(rooms, eq(rooms.id, sql`coalesce(${stays.roomId}, ${reservations.roomId})`))
    .where(inArray(reservations.id, ids));

  const guests = await tx
    .select({
      reservationId: reservationGuests.reservationId,
      id: reservationGuests.customerId,
      name: customers.name,
    })
    .from(reservationGuests)
    .leftJoin(customers, eq(customers.customerId, reservationGuests.customerId))
    .where(
      and(inArray(reservationGuests.reservationId, ids), isNotNull(reservationGuests.customerId)),
    )
    .orderBy(desc(reservationGuests.isPrimary), asc(reservationGuests.createdAt));

  return ids.flatMap((id): Related[] => {
    const row = booked.find((one) => one.id === id);

    if (!row) return [];

    return [
      ...(withReservation ? [{ type: 'reservation' as const, id, label: row.number }] : []),
      ...(row.groupId ? [{ type: 'group' as const, id: row.groupId, label: row.groupName }] : []),
      ...room(row.roomId, row.roomNumber),
      ...guests.flatMap((guest) =>
        guest.reservationId === id && guest.id
          ? [{ type: 'guest' as const, id: guest.id, label: guest.name ?? '' }]
          : [],
      ),
    ];
  });
};

/** A reservation and its chain, when there is one. */
const reservationChain = (tx: Tx, id: string | null | undefined) =>
  chainsOf(tx, id ? [id] : [], true);

/** A folio's reservation and its chain, or the group of a master folio. */
const folioLinks = async (tx: Tx, id: string): Promise<Related[]> => {
  const [folio] = await tx
    .select({
      reservationId: folios.reservationId,
      groupId: folios.groupId,
      groupName: reservations.groupName,
    })
    .from(folios)
    .leftJoin(
      reservations,
      and(eq(reservations.groupId, folios.groupId), eq(reservations.propertyId, folios.propertyId)),
    )
    .where(eq(folios.id, id))
    .orderBy(asc(reservations.number))
    .limit(1);

  if (folio?.reservationId) return reservationChain(tx, folio.reservationId);

  return folio?.groupId ? [{ type: 'group', id: folio.groupId, label: folio.groupName ?? '' }] : [];
};

/** A housekeeping task's room, then its stay's reservation and chain. */
const taskLinks = async (tx: Tx, id: string): Promise<Related[]> => {
  const [task] = await tx
    .select({
      roomId: housekeepingTasks.roomId,
      roomNumber: rooms.number,
      reservationId: stays.reservationId,
    })
    .from(housekeepingTasks)
    .leftJoin(rooms, eq(rooms.id, housekeepingTasks.roomId))
    .leftJoin(stays, eq(stays.id, housekeepingTasks.stayId))
    .where(eq(housekeepingTasks.id, id));

  return task
    ? [...room(task.roomId, task.roomNumber), ...(await reservationChain(tx, task.reservationId))]
    : [];
};

const maintenanceLinks = async (tx: Tx, id: string): Promise<Related[]> => {
  const [order] = await tx
    .select({ roomId: maintenanceOrders.roomId, roomNumber: rooms.number })
    .from(maintenanceOrders)
    .leftJoin(rooms, eq(rooms.id, maintenanceOrders.roomId))
    .where(eq(maintenanceOrders.id, id));

  return room(order?.roomId ?? null, order?.roomNumber ?? null);
};

/** The reservations a channel booking made, each with its chain. */
const channelBookingLinks = async (tx: Tx, id: string): Promise<Related[]> => {
  const made = await tx
    .select({ id: reservations.id })
    .from(reservations)
    .where(eq(reservations.channelBookingId, id))
    .orderBy(asc(reservations.number));

  return chainsOf(
    tx,
    made.map((one) => one.id),
    true,
  );
};

/** The reservation a check, service order or table booking is charged to. */
const reservationOf = async (
  tx: Tx,
  table: typeof checks | typeof serviceOrders | typeof tableBookings,
  id: string,
) => {
  const [row] = await tx.select({ id: table.reservationId }).from(table).where(eq(table.id, id));

  return row?.id;
};

const linkedOf = async (tx: Tx, subject: NoteSubject): Promise<Related[]> => {
  switch (subject.type) {
    case 'reservation':
      return chainsOf(tx, [subject.id], false);
    case 'folio':
      return folioLinks(tx, subject.id);
    case 'check':
      return reservationChain(tx, await reservationOf(tx, checks, subject.id));
    case 'service_order':
      return reservationChain(tx, await reservationOf(tx, serviceOrders, subject.id));
    case 'table_booking':
      return reservationChain(tx, await reservationOf(tx, tableBookings, subject.id));
    case 'housekeeping_task':
      return taskLinks(tx, subject.id);
    case 'maintenance_order':
      return maintenanceLinks(tx, subject.id);
    case 'channel_booking':
      return channelBookingLinks(tx, subject.id);
    default:
      return [];
  }
};

/**
 * The records whose notes `subject`'s panel shows below its own, in the registry's order:
 * a reservation's group, room and guests; a folio, check, service order or table booking's
 * reservation and its chain; a task's room and stay. Each record once, never the subject.
 */
export const relatedOf = async (tx: Tx, subject: NoteSubject): Promise<Related[]> => {
  const seen = new Set([`${subject.type}:${subject.id}`]);

  return (await linkedOf(tx, subject)).filter((one) => {
    const key = `${one.type}:${one.id}`;

    if (seen.has(key)) return false;
    seen.add(key);

    return true;
  });
};
