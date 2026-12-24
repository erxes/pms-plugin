import { POS_READS } from '#/modules/restaurant/rules/access.ts';
import { and, asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { outletHalls, outletTables } from '#/db/schema/restaurant.ts';
import { reads, writes } from '#/orpc.ts';
import { fail } from '#/lib/errors.ts';
import { Id } from '#/lib/validation.ts';
import { ofRecord, Within } from '#/modules/access/scope.ts';
import { loadOutlet, OutletTable, tablesOf } from '../models/model.ts';
import {
  BATCH_GAP,
  BATCH_TABLE,
  batchHallSize,
  hallColumns,
  hallTables,
  loadHall,
  TableName,
} from '../rules/floor.ts';
import { freeSpots, type Footprint } from '../rules/outline.ts';
import { nameTaken } from '../services/hallTables.ts';
import { insertHall } from './halls.ts';

const tables = reads(POS_READS)
  .use(ofRecord('outlet', 'outletId'))
  .route({ summary: "List an outlet's tables with their hall and place on its floor" })
  .input(Within.extend({ outletId: Id }))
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

  return insertHall(tx, orgId, { outletId, name, ...batchHallSize(count) });
};

/**
 * Adds tables in a go, "1" to "12", as squares on a hall's free floor: the hall given, else the
 * outlet's first, else a new one sized for them, named `hallName` or after the outlet. The floor
 * plan editor moves them after.
 */
const addTables = writes(PERMISSIONS.hallManage)
  .use(ofRecord('outlet', 'outletId'))
  .route({ summary: "Add a batch of tables by name to a hall's free floor" })
  .input(
    Within.extend({
      outletId: Id,
      hallId: Id.optional(),
      hallName: z.string().trim().min(1).max(100).optional(),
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
    const outlet = await loadOutlet(tx, input.outletId);

    const room = input.hallId
      ? await loadHall(tx, input.hallId)
      : await hallFor(
          tx,
          member.orgId,
          input.outletId,
          input.hallName ?? outlet.name,
          input.names.length,
        );

    if (room.outletId !== input.outletId) {
      throw fail('NOT_FOUND', 'No such hall at this outlet', { record: 'outlet_hall' });
    }

    const standing: Omit<Footprint, 'rotation'>[] = await hallTables(tx, room.id);

    const placed = input.names.map((name, index) => {
      const [spot] = freeSpots(room, BATCH_TABLE, standing, BATCH_GAP);

      if (!spot) {
        throw fail('NO_ROOM', `${room.name} has no room for ${input.names.length - index} more`, {
          count: input.names.length - index,
        });
      }

      standing.push({ ...spot, ...BATCH_TABLE });

      return { name, seats: input.seats, ...spot, ...BATCH_TABLE };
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
