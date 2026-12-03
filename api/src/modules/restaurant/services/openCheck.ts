import { and, asc, eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { outlets, outletTables } from '#/db/schema/restaurant.ts';
import { checks } from '#/db/schema/checks.ts';
import { found } from '#/lib/errors.ts';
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
 * Opens a check at an outlet, at one of its tables or none; gives its id. `paid` is an order the
 * guest already paid for: it opens even after the outlet or its table was turned off since, at no
 * table if its own is gone.
 */
export const openCheck = async (
  tx: Tx,
  member: { orgId: string; userId: string },
  input: { outletId: string; tableId: string | null; covers: number | null; paid?: boolean },
) => {
  const [outlet] = await tx
    .select({ id: outlets.id, propertyId: outlets.propertyId })
    .from(outlets)
    .where(and(eq(outlets.id, input.outletId), input.paid ? undefined : eq(outlets.active, true)));

  const { id: outletId, propertyId } = found(outlet, 'outlet');

  const [saved] = await tx
    .insert(checks)
    .values({
      orgId: member.orgId,
      number: await nextNumber(tx, member.orgId, 'check', propertyId),
      propertyId,
      outletId,
      ...(input.paid
        ? await standingTable(tx, input.tableId)
        : await tableAt(tx, outletId, input.tableId)),
      covers: input.covers,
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
