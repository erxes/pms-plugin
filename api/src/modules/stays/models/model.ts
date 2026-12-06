import { asc, eq, getTableColumns } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { rooms } from '#/db/schema/property.ts';
import { stayRooms, stays } from '#/db/schema/reservations.ts';
import { found } from '#/lib/errors.ts';

// `notes` is the old free text, now a reservation note in `pms_notes`: nothing reads it.
const { orgId, notes, ...columns } = getTableColumns(stays);
const { orgId: _moveOrg, ...moveColumns } = getTableColumns(stayRooms);

export const stayColumns = columns;

export type StayRow = Omit<typeof stays.$inferSelect, 'orgId' | 'notes'>;

export const Stay = createSelectSchema(stays).omit({ orgId: true, notes: true });

export const StayRoom = createSelectSchema(stayRooms)
  .omit({ orgId: true })
  .extend({ roomNumber: z.string() });

export const lockStay = async (tx: Tx, id: string) =>
  found((await tx.select(columns).from(stays).where(eq(stays.id, id)).for('update'))[0], 'stay');

export const stayOfReservation = async (tx: Tx, reservationId: string) =>
  (await tx.select(columns).from(stays).where(eq(stays.reservationId, reservationId)))[0] ?? null;

export const roomsOfStay = (tx: Tx, stayId: string) =>
  tx
    .select({ ...moveColumns, roomNumber: rooms.number })
    .from(stayRooms)
    .innerJoin(rooms, eq(rooms.id, stayRooms.roomId))
    .where(eq(stayRooms.stayId, stayId))
    .orderBy(asc(stayRooms.fromAt), asc(stayRooms.id));
