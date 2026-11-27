import { and, asc, eq, getTableColumns } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import {
  Fixture,
  outletHalls,
  outletTables,
  PLAN_UNITS,
  TABLE_KINDS,
} from '#/db/schema/restaurant.ts';
import { found } from '#/lib/errors.ts';
import { NamedTranslations } from '#/lib/translations.ts';
import { Id } from '#/lib/validation.ts';
import {
  MAX_CORNERS,
  MIN_CORNERS,
  type OutlineProblem,
  outlineProblem,
  type Point,
} from './outline.ts';

const { orgId: _hallOrg, ...hallColumns } = getTableColumns(outletHalls);

/** A table added in a batch: a 4 × 4 square, two units clear of the walls and the others. */
export const BATCH_TABLE = { width: 4, height: 4 };
export const BATCH_GAP = 2;

const PER_ROW = 6;
const STEP = BATCH_TABLE.width + BATCH_GAP;

/** The rows a plan's depth holds: past it, a row takes more tables instead. */
const MOST_ROWS = Math.floor((PLAN_UNITS - BATCH_GAP) / STEP);

/** A new hall's size for `count` batch tables: rows of six, or longer rows once the plan is full. */
export const batchHallSize = (count: number) => {
  const perRow = Math.max(PER_ROW, Math.ceil(count / MOST_ROWS));

  return {
    width: BATCH_GAP + STEP * Math.min(count, perRow),
    depth: BATCH_GAP + STEP * Math.ceil(count / perRow),
  };
};

export { hallColumns };

/** A corner of the room, in whole grid units within the floor plan. */
const Corner = z.object({
  x: z.int().min(0).max(PLAN_UNITS),
  y: z.int().min(0).max(PLAN_UNITS),
});

export const Hall = createSelectSchema(outletHalls, {
  outline: z.array(Corner),
  fixtures: z.array(Fixture),
  translations: NamedTranslations,
}).omit({ orgId: true });

/** A table on a hall's floor plan. */
export const PlacedTable = createSelectSchema(outletTables).omit({ orgId: true });

export const TableName = z.string().trim().min(1).max(50);

export const Units = z.int().min(1).max(PLAN_UNITS);

/** A table as the floor plan editor saves it: without `id`, a new one. */
export const TableInput = z.object({
  id: Id.optional(),
  name: TableName,
  kind: z.enum(TABLE_KINDS),
  seats: z.int().min(1).max(100),
  x: z.int().min(0).max(PLAN_UNITS),
  y: z.int().min(0).max(PLAN_UNITS),
  width: Units,
  height: Units,
  rotation: z.int().min(0).max(359),
});

export type TableInput = z.infer<typeof TableInput>;

/** The fixtures a plan holds at most, each one's id its own. */
export const Fixtures = z
  .array(Fixture)
  .max(500)
  .refine(
    (fixtures) => new Set(fixtures.map((fixture) => fixture.id)).size === fixtures.length,
    'Two fixtures share an id',
  );

/** The room's corners in order, as the editor draws them: the walls run corner to corner. */
export const Outline = z
  .array(Corner)
  .min(MIN_CORNERS, `A room needs at least ${MIN_CORNERS} corners`)
  .max(MAX_CORNERS, `A room has at most ${MAX_CORNERS} corners`);

const problemText = (
  problem: Exclude<OutlineProblem, { kind: 'corners' }>,
  width: number,
  depth: number,
) => {
  switch (problem.kind) {
    case 'outside':
      return `The corner at ${problem.corner.x}, ${problem.corner.y} is outside the ${width} × ${depth} floor plan`;
    case 'repeated':
      return `Two corners are at ${problem.corner.x}, ${problem.corner.y}`;
    case 'crossing':
      return 'The room’s walls cross';
  }
};

/**
 * Refuses an outline that isn't a room of the floor plan: a corner off it or drawn twice, or
 * walls that cross. `Outline` itself counts the corners.
 */
export const checkOutline = (
  room: { width: number; depth: number; outline?: Point[] | undefined },
  ctx: z.RefinementCtx,
) => {
  const problem = room.outline && outlineProblem(room.outline, room.width, room.depth);

  if (problem && problem.kind !== 'corners') {
    ctx.addIssue({
      code: 'custom',
      message: problemText(problem, room.width, room.depth),
      path: ['outline'],
    });
  }
};

/** Refuses a fixture off the plan; the editor keeps them on it. */
export const checkFixtures = (
  plan: { width: number; depth: number; fixtures: Fixture[] },
  ctx: z.RefinementCtx,
) => {
  const off = plan.fixtures.find(
    (fixture) => fixture.x + fixture.width > plan.width || fixture.y + fixture.height > plan.depth,
  );

  if (off) {
    ctx.addIssue({
      code: 'custom',
      message: `A ${off.kind} is off the ${plan.width} × ${plan.depth} floor plan`,
      path: ['fixtures'],
    });
  }
};

/** Refuses a table off the plan, by its unturned box, as the editor keeps it on the plan. */
export const checkTables = (
  plan: { width: number; depth: number; tables: TableInput[] },
  ctx: z.RefinementCtx,
) => {
  const off = plan.tables.find(
    (table) => table.x + table.width > plan.width || table.y + table.height > plan.depth,
  );

  if (off) {
    ctx.addIssue({
      code: 'custom',
      message: `Table ${off.name} is off the ${plan.width} × ${plan.depth} floor plan`,
      path: ['tables'],
    });
  }
};

/** A hall's tables in use, top to bottom and left to right, as a floor reads. */
export const hallTables = (tx: Tx, hallId: string) => {
  const { orgId: _tableOrg, ...tableColumns } = getTableColumns(outletTables);

  return tx
    .select(tableColumns)
    .from(outletTables)
    .where(and(eq(outletTables.hallId, hallId), eq(outletTables.active, true)))
    .orderBy(asc(outletTables.y), asc(outletTables.x), asc(outletTables.name));
};

const selectHall = (tx: Tx, id: string) =>
  tx
    .select(hallColumns)
    .from(outletHalls)
    .where(and(eq(outletHalls.id, id), eq(outletHalls.active, true)));

/** A hall in use, or NOT_FOUND. */
export const loadHall = async (tx: Tx, id: string) =>
  found((await selectHall(tx, id))[0], 'outlet_hall');

/**
 * A hall in use, locked as a booking locks it (`lockPlace`), so taking it off the floor and
 * booking it go one at a time; or NOT_FOUND.
 */
export const lockHall = async (tx: Tx, id: string) =>
  found((await selectHall(tx, id).for('update'))[0], 'outlet_hall');

/** The hall and the tables on its floor plan. */
export const floorOf = async (tx: Tx, id: string) => ({
  ...(await loadHall(tx, id)),
  tables: await hallTables(tx, id),
});
