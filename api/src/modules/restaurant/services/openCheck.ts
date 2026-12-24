import { and, asc, eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { outlets, outletTables } from '#/db/schema/restaurant.ts';
import { checks } from '#/db/schema/checks.ts';
import { found } from '#/lib/errors.ts';
import { lockInHouse } from '#/modules/reservations/models/model.ts';
import { nextNumber } from '#/modules/settings/procedures/settings.ts';

/** The table a check sits at, by its outlet: its id and name, or none. */
export const tableAt = async (tx: Tx, outletId: string, tableId: string | null) => {
  if (!tableId) return { tableId: null, tableName: '' };

  const [table] = await tx
    .select({ id: outletTables.id, name: outletTables.name })
    .from(outletTables)
    .where(
      and(
        eq(outletTables.id, tableId),
        eq(outletTables.outletId, outletId),
        eq(outletTables.active, true),
      ),
    );

  const { id, name } = found(table, 'outlet_table');

  return { tableId: id, tableName: name };
};

/** The table to seat a paid order at: its own while it stands, else none. */
const standingTable = async (tx: Tx, tableId: string | null) => {
  if (!tableId) return { tableId: null, tableName: '' };

  const [table] = await tx
    .select({ id: outletTables.id, name: outletTables.name })
    .from(outletTables)
    .where(and(eq(outletTables.id, tableId), eq(outletTables.active, true)));

  return table ? { tableId: table.id, tableName: table.name } : { tableId: null, tableName: '' };
};

/**
 * Opens a check at an outlet, at one of its tables or none; gives its id. `roomReservationId`
 * makes it room service for a guest in the house at the outlet's property, at no table. `paid` is
 * an order the guest already paid for: it opens even after the outlet or its table was turned off
 * since, at no table if its own is gone.
 */
export const openCheck = async (
  tx: Tx,
  member: { orgId: string; userId: string },
  input: {
    outletId: string;
    tableId: string | null;
    covers: number | null;
    roomReservationId?: string | null;
    paid?: boolean;
  },
) => {
  const [outlet] = await tx
    .select({ id: outlets.id, propertyId: outlets.propertyId })
    .from(outlets)
    .where(and(eq(outlets.id, input.outletId), input.paid ? undefined : eq(outlets.active, true)));

  const { id: outletId, propertyId } = found(outlet, 'outlet');

  // A reservation at another property is not found, so its number and status stay hidden.
  const room = input.roomReservationId
    ? await lockInHouse(tx, input.roomReservationId, propertyId)
    : null;

  const [saved] = await tx
    .insert(checks)
    .values({
      orgId: member.orgId,
      number: await nextNumber(tx, propertyId, 'check'),
      propertyId,
      outletId,
      ...(input.paid
        ? await standingTable(tx, input.tableId)
        : await tableAt(tx, outletId, input.tableId)),
      covers: input.covers,
      roomReservationId: room?.id ?? null,
      orderType: room ? 'room_service' : 'dine_in',
      createdBy: member.userId,
    })
    .returning({ id: checks.id });

  return found(saved, 'check').id;
};

/**
 * The check a booked party seated at a table runs on. A waiter often opens it at the table before
 * the host marks the booking seated, so the check already open there is the party's; a second one
 * would split their order in two. With none open, a new one opens.
 */
export const seatCheck = async (
  tx: Tx,
  member: { orgId: string; userId: string },
  input: { outletId: string; tableId: string | null; covers: number },
) => {
  const [open] = input.tableId
    ? await tx
        .select({ id: checks.id })
        .from(checks)
        .where(
          and(
            eq(checks.outletId, input.outletId),
            eq(checks.tableId, input.tableId),
            eq(checks.status, 'open'),
          ),
        )
        .orderBy(asc(checks.createdAt))
        .limit(1)
    : [];

  return open?.id ?? openCheck(tx, member, input);
};
