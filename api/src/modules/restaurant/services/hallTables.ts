import { and, eq, gt, inArray, notInArray, or, type SQL, sql } from 'drizzle-orm';
import { type Tx, uniqueViolation } from '#/db/client.ts';
import { outletHalls, outletTables } from '#/db/schema/restaurant.ts';
import { checks } from '#/db/schema/checks.ts';
import { tableBookings } from '#/db/schema/tableBookings.ts';
import { fail } from '#/lib/errors.ts';
import { HOLDING } from '../rules/bookings.ts';
import { hallTables, type TableInput } from '../rules/floor.ts';

export const nameTaken = (error: unknown): never => {
  if (uniqueViolation(error) === 'pms_outlet_tables_org_outlet_name_key') {
    throw fail('TAKEN', 'The outlet has a table by that name', { field: 'name' });
  }

  throw error;
};

/** Refuses taking tables, a hall or an outlet out of use while a booking still to come holds it. */
const refuseBooked = async (tx: Tx, holds: SQL | undefined) => {
  const [held] = await tx
    .select({ guest: tableBookings.guestName })
    .from(tableBookings)
    .where(
      and(inArray(tableBookings.status, [...HOLDING]), gt(tableBookings.endsAt, new Date()), holds),
    )
    .limit(1);

  if (held) {
    throw fail('TABLE_TAKEN', `A booking for ${held.guest} holds them`, { tables: held.guest });
  }
};

/**
 * Refuses taking tables, or a whole hall, off the floor while a check is open at one of them or
 * a booking still to come holds them: move or cancel those first.
 */
export const refuseBusy = async (tx: Tx, tableIds: string[], hallId?: string) => {
  if (!tableIds.length && !hallId) return;

  await refuseBooked(
    tx,
    or(
      tableIds.length
        ? sql`${tableBookings.tableIds} && ${sql.param(tableIds)}::text[]`
        : undefined,
      hallId ? eq(tableBookings.hallId, hallId) : undefined,
    ),
  );

  const [busy] = await tx
    .select({ number: checks.number, table: checks.tableName })
    .from(checks)
    .where(and(inArray(checks.tableId, tableIds), eq(checks.status, 'open')));

  if (busy) {
    throw fail('TABLE_IN_USE', `Check ${busy.number} is open at table ${busy.table}`, {
      check: busy.number,
    });
  }
};

/**
 * Refuses turning an outlet off while a check is open there or a booking still to come holds it.
 * Its halls are locked first, as a booking locks its hall, so a booking made meanwhile waits and
 * then finds the outlet off.
 */
export const refuseOutletBusy = async (tx: Tx, outletId: string) => {
  await tx
    .select({ id: outletHalls.id })
    .from(outletHalls)
    .where(eq(outletHalls.outletId, outletId))
    .for('update');
  await refuseBooked(tx, eq(tableBookings.outletId, outletId));

  const [busy] = await tx
    .select({ number: checks.number })
    .from(checks)
    .where(and(eq(checks.outletId, outletId), eq(checks.status, 'open')));

  if (busy) {
    throw fail('TABLE_IN_USE', `Check ${busy.number} is still open`, { check: busy.number });
  }
};

const kept = (table: TableInput): table is TableInput & { id: string } => table.id !== undefined;

/** Writes the editor's tables: kept ones move, new ones are added, ones left out are removed. */
export const saveTables = async (
  tx: Tx,
  room: { id: string; outletId: string; orgId: string },
  tables: TableInput[],
) => {
  const standing = new Set((await hallTables(tx, room.id)).map((table) => table.id));
  const keep = tables.filter(kept);
  const stranger = keep.find((table) => !standing.has(table.id));

  if (stranger) {
    throw fail('NOT_FOUND', `${stranger.name} is not a table of this hall`, {
      record: 'outlet_table',
    });
  }

  const gone = [...standing].filter((id) => !keep.some((table) => table.id === id));

  await refuseBusy(tx, gone);
  await tx
    .update(outletTables)
    .set({ active: false })
    .where(
      and(
        eq(outletTables.hallId, room.id),
        keep.length
          ? notInArray(
              outletTables.id,
              keep.map((table) => table.id),
            )
          : undefined,
      ),
    );

  // Names first move out of the way, so two tables can swap names in one save.
  await Promise.all(
    keep.map(({ id }) =>
      tx
        .update(outletTables)
        .set({ name: `~${id}` })
        .where(eq(outletTables.id, id)),
    ),
  );
  await Promise.all(
    keep.map(({ id, ...fields }) =>
      tx.update(outletTables).set(fields).where(eq(outletTables.id, id)).catch(nameTaken),
    ),
  );

  const added = tables.filter((table) => !kept(table));

  if (added.length) {
    await tx
      .insert(outletTables)
      .values(
        added.map((table) => ({
          ...table,
          orgId: room.orgId,
          outletId: room.outletId,
          hallId: room.id,
        })),
      )
      .catch(nameTaken);
  }
};
