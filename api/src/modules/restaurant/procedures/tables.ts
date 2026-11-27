import { and, asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { outletHalls, outletTables, PLAN_UNITS } from '#/db/schema/restaurant.ts';
import { reads, writes } from '#/orpc.ts';
import { fail } from '#/lib/errors.ts';
import { Id } from '#/lib/validation.ts';
import { loadOutlet, OutletTable, tablesOf } from '../models/model.ts';
import { hallColumns, hallTables, loadHall, TableName } from '../rules/floor.ts';
import { freeSpots, type Footprint } from '../rules/outline.ts';
import { nameTaken } from '../services/hallTables.ts';
import { insertHall } from './halls.ts';

/** A table added in a batch: a 4 × 4 square, two units clear of the others. */
const SQUARE = { width: 4, height: 4 };
const GAP = 2;
const PER_ROW = 6;
const STEP = SQUARE.width + GAP;

/** The rows a plan's depth holds: past it, a row takes more tables instead. */
const MOST_ROWS = Math.floor((PLAN_UNITS - GAP) / STEP);

const tables = reads(PERMISSIONS.view)
  .route({ summary: "List an outlet's tables with their hall and place on its floor" })
  .input(z.object({ outletId: Id }))
  .output(z.array(OutletTable))
  .handler(({ input, context: { tx } }) => tablesOf(tx, input.outletId));

/** The outlet's first hall, or a new one sized for `count` tables, in rows of six or more. */
const hallFor = async (tx: Tx, orgId: string, outletId: string, name: string, count: number) => {
  const [first] = await tx
    .select(hallColumns)
    .from(outletHalls)
    .where(and(eq(outletHalls.outletId, outletId), eq(outletHalls.active, true)))
    .orderBy(asc(outletHalls.sort), asc(outletHalls.createdAt))
    .limit(1);

  if (first) return first;

  const perRow = Math.max(PER_ROW, Math.ceil(count / MOST_ROWS));

  return insertHall(tx, orgId, {
    outletId,
    name,
    width: GAP + STEP * Math.min(count, perRow),
    depth: GAP + STEP * Math.ceil(count / perRow),
  });
};

/**
 * Adds tables in a go, "1" to "12", as squares on a hall's free floor: the hall given, else the
 * outlet's first, else a new one sized for them. The floor plan editor moves them after.
 */
const addTables = writes(PERMISSIONS.hallManage)
  .route({ summary: "Add a batch of tables by name to a hall's free floor" })
  .input(
    z.object({
      outletId: Id,
      hallId: Id.optional(),
      hallName: z.string().trim().min(1).max(100).default('Main hall'),
      names: z
        .array(TableName)
        .min(1)
        .max(200)
        .transform((names) => [...new Set(names)]),
      seats: z.int().min(1).max(100).default(4),
    }),
  )
  .output(z.array(OutletTable))
  .handler(async ({ input, context: { tx, member } }) => {
    await loadOutlet(tx, input.outletId);

    const room = input.hallId
      ? await loadHall(tx, input.hallId)
      : await hallFor(tx, member.orgId, input.outletId, input.hallName, input.names.length);

    if (room.outletId !== input.outletId) {
      throw fail('NOT_FOUND', 'No such hall at this outlet', { record: 'outlet_hall' });
    }

    const standing: Omit<Footprint, 'rotation'>[] = await hallTables(tx, room.id);

    const placed = input.names.map((name, index) => {
      const [spot] = freeSpots(room, SQUARE, standing, GAP);

      if (!spot) {
        throw fail('NO_ROOM', `${room.name} has no room for ${input.names.length - index} more`, {
          count: input.names.length - index,
        });
      }

      standing.push({ ...spot, ...SQUARE });

      return { name, seats: input.seats, ...spot, ...SQUARE };
    });

    await tx
      .insert(outletTables)
      .values(
        placed.map((table) => ({
          ...table,
          orgId: member.orgId,
          outletId: input.outletId,
          hallId: room.id,
        })),
      )
      .catch(nameTaken);

    // A floor plan editor opened before this can no longer save over the tables just added.
    await tx
      .update(outletHalls)
      .set({ version: sql`${outletHalls.version} + 1` })
      .where(eq(outletHalls.id, room.id));

    return tablesOf(tx, input.outletId);
  });

export const tableProcedures = { tables, addTables };
