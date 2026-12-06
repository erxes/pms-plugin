import { and, asc, desc, eq, isNotNull, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { inOrder } from '#/lib/sequence.ts';
import { checks } from '#/db/schema/checks.ts';
import { folios } from '#/db/schema/folios.ts';
import { housekeepingTasks, maintenanceOrders } from '#/db/schema/operations.ts';
import { reservationGuests, reservations, stays } from '#/db/schema/reservations.ts';
import { serviceOrders } from '#/db/schema/services.ts';
import { tableBookings } from '#/db/schema/tableBookings.ts';
import type { NoteSubject } from '../models/model.ts';

/** A record whose notes another record's panel shows, labelled by what it is to it. */
export type Related = {
  type: 'reservation' | 'group' | 'room' | 'guest' | 'folio';
  id: string;
};

const room = (id: string | null): Related[] => (id ? [{ type: 'room', id }] : []);

/** A reservation's group, the room it holds (the stay's while in house) and its guests. */
const chainOf = async (tx: Tx, reservationId: string): Promise<Related[]> => {
  const [row] = await tx
    .select({
      groupId: reservations.groupId,
      roomId: sql<string | null>`coalesce(${stays.roomId}, ${reservations.roomId})`,
    })
    .from(reservations)
    .leftJoin(stays, and(eq(stays.reservationId, reservations.id), eq(stays.status, 'in_house')))
    .where(eq(reservations.id, reservationId));

  if (!row) return [];

  const guests = await tx
    .select({ id: reservationGuests.customerId })
    .from(reservationGuests)
    .where(
      and(
        eq(reservationGuests.reservationId, reservationId),
        isNotNull(reservationGuests.customerId),
      ),
    )
    .orderBy(desc(reservationGuests.isPrimary), asc(reservationGuests.createdAt));

  return [
    ...(row.groupId ? [{ type: 'group' as const, id: row.groupId }] : []),
    ...room(row.roomId),
    ...guests.flatMap(({ id }) => (id ? [{ type: 'guest' as const, id }] : [])),
  ];
};

/** A reservation and its chain, when there is one. */
const reservationChain = async (tx: Tx, id: string | null | undefined): Promise<Related[]> =>
  id ? [{ type: 'reservation', id }, ...(await chainOf(tx, id))] : [];

const linkedOf = async (tx: Tx, subject: NoteSubject): Promise<Related[]> => {
  switch (subject.type) {
    case 'reservation':
      return chainOf(tx, subject.id);
    case 'folio': {
      const [folio] = await tx
        .select({ reservationId: folios.reservationId, groupId: folios.groupId })
        .from(folios)
        .where(eq(folios.id, subject.id));

      if (folio?.reservationId) return reservationChain(tx, folio.reservationId);

      return folio?.groupId ? [{ type: 'group', id: folio.groupId }] : [];
    }

    case 'check': {
      const [check] = await tx
        .select({ id: checks.reservationId })
        .from(checks)
        .where(eq(checks.id, subject.id));

      return reservationChain(tx, check?.id);
    }

    case 'service_order': {
      const [order] = await tx
        .select({ id: serviceOrders.reservationId })
        .from(serviceOrders)
        .where(eq(serviceOrders.id, subject.id));

      return reservationChain(tx, order?.id);
    }

    case 'table_booking': {
      const [booking] = await tx
        .select({ id: tableBookings.reservationId })
        .from(tableBookings)
        .where(eq(tableBookings.id, subject.id));

      return reservationChain(tx, booking?.id);
    }

    case 'housekeeping_task': {
      const [task] = await tx
        .select({ roomId: housekeepingTasks.roomId, reservationId: stays.reservationId })
        .from(housekeepingTasks)
        .leftJoin(stays, eq(stays.id, housekeepingTasks.stayId))
        .where(eq(housekeepingTasks.id, subject.id));

      return task
        ? [...room(task.roomId), ...(await reservationChain(tx, task.reservationId))]
        : [];
    }

    case 'maintenance_order': {
      const [order] = await tx
        .select({ roomId: maintenanceOrders.roomId })
        .from(maintenanceOrders)
        .where(eq(maintenanceOrders.id, subject.id));

      return room(order?.roomId ?? null);
    }

    case 'channel_booking': {
      const made = await tx
        .select({ id: reservations.id })
        .from(reservations)
        .where(eq(reservations.channelBookingId, subject.id))
        .orderBy(asc(reservations.number));

      const chains: Related[] = [];

      await inOrder(made, async ({ id }) => chains.push(...(await reservationChain(tx, id))));

      return chains;
    }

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
