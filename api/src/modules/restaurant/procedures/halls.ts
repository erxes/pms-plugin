import { POS_READS } from '#/modules/restaurant/rules/access.ts';
import { and, asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { outletHalls, outlets, outletTables } from '#/db/schema/restaurant.ts';
import { checks } from '#/db/schema/checks.ts';
import { reads, writes } from '#/orpc.ts';
import { fail, found } from '#/lib/errors.ts';
import { NamedTranslations } from '#/lib/translations.ts';
import { changesSomething, Id, NOTHING_TO_CHANGE } from '#/lib/validation.ts';
import { type FilterFields, Narrow, narrowed } from '#/modules/listFilter.ts';
import { inProperty, ofRecord, Within } from '#/modules/access/scope.ts';
import { loadOutlet } from '../models/model.ts';
import { refuseBusy, saveTables } from '../services/hallTables.ts';
import {
  checkFixtures,
  checkOutline,
  checkTables,
  Fixtures,
  floorOf,
  Hall,
  hallColumns,
  hallTables,
  loadHall,
  lockHall,
  Outline,
  PlacedTable,
  TableInput,
  Units,
} from '../rules/floor.ts';
import { type Point, rectangle } from '../rules/outline.ts';

const HallName = z.string().trim().min(1).max(100);

/** A hall with the tables on its floor plan. */
const Floor = Hall.extend({ tables: z.array(PlacedTable) });

const FILTER: FilterFields = {
  'subject.name': { expr: outletHalls.name, type: 'text' },
  'subject.outletId': { expr: outletHalls.outletId, type: 'select' },
  'subject.bookable': { expr: outletHalls.bookable, type: 'boolean' },
};

/**
 * A property's or an outlet's halls, in their outlet's order, with how many tables, seats and
 * open checks each has.
 */
const halls = reads(POS_READS)
  .use(inProperty())
  .route({ summary: "List a property's or an outlet's halls with their tables and seat counts" })
  .input(Narrow.extend({ propertyId: Id, outletId: Id.optional() }))
  .output(
    z.array(
      Hall.extend({
        outletName: z.string(),
        tables: z.int(),
        seats: z.int(),
        openChecks: z.int(),
      }),
    ),
  )
  .handler(({ input, context: { tx, member } }) =>
    tx
      .select({
        ...hallColumns,
        outletName: outlets.name,
        tables: sql`count(${outletTables.id})`.mapWith(Number),
        seats: sql`coalesce(sum(${outletTables.seats}), 0)`.mapWith(Number),
        openChecks:
          sql`(select count(*) from ${checks} c join ${outletTables} t on t.id = c.table_id
          where t.hall_id = ${outletHalls.id} and c.status = 'open')`.mapWith(Number),
      })
      .from(outletHalls)
      .innerJoin(outlets, eq(outlets.id, outletHalls.outletId))
      .leftJoin(
        outletTables,
        and(eq(outletTables.hallId, outletHalls.id), eq(outletTables.active, true)),
      )
      .where(
        and(
          eq(outletHalls.active, true),
          eq(outlets.propertyId, input.propertyId),
          input.outletId ? eq(outletHalls.outletId, input.outletId) : undefined,
          narrowed(input, { fields: FILTER, search: [outletHalls.name], userId: member.userId }),
        ),
      )
      .groupBy(outletHalls.id, outlets.name)
      .orderBy(asc(outlets.name), asc(outletHalls.sort), asc(outletHalls.createdAt)),
  );

const hall = reads(POS_READS)
  .use(ofRecord('hall'))
  .route({ summary: "Get one hall's floor plan: walls, fixtures and tables" })
  .input(Within.extend({ id: Id }))
  .output(Floor)
  .handler(({ input, context: { tx } }) => floorOf(tx, input.id));

/** The outlet's next hall, listed last. */
export const insertHall = async (
  tx: Tx,
  orgId: string,
  room: { outletId: string; name: string; width: number; depth: number; outline?: Point[] },
) => {
  const [saved] = await tx
    .insert(outletHalls)
    .values({
      ...room,
      orgId,
      outline: room.outline ?? rectangle(room.width, room.depth),
      sort: sql`(select coalesce(max(${outletHalls.sort}), -1) + 1 from ${outletHalls} where ${outletHalls.outletId} = ${room.outletId})`,
    })
    .returning(hallColumns);

  return found(saved, 'outlet_hall');
};

/** A new, empty hall: its room the rectangle of its size, or the outline drawn. */
const addHall = writes(PERMISSIONS.hallManage)
  .use(ofRecord('outlet', 'outletId'))
  .route({ summary: 'Add a hall to an outlet with the shape of its room' })
  .input(
    Within.extend({
      outletId: Id,
      name: HallName,
      width: Units.default(40),
      depth: Units.default(24),
      outline: Outline.optional(),
    }).superRefine(checkOutline),
  )
  .output(Hall)
  .handler(async ({ input: { propertyId: _property, ...room }, context: { tx, member } }) => {
    await loadOutlet(tx, room.outletId);

    return insertHall(tx, member.orgId, room);
  });

/** A hall is turned off with its tables, once no check is open at one of them. */
const removeHall = writes(PERMISSIONS.hallManage)
  .use(ofRecord('hall'))
  .route({ summary: 'Turn off a hall and its tables once no open check or booking holds them' })
  .input(Within.extend({ id: Id }))
  .output(z.object({ id: z.string() }))
  .handler(async ({ input, context: { tx } }) => {
    const room = await lockHall(tx, input.id);
    const standing = await hallTables(tx, room.id);

    await refuseBusy(
      tx,
      standing.map((table) => table.id),
      room.id,
    );
    await tx.update(outletTables).set({ active: false }).where(eq(outletTables.hallId, room.id));
    await tx.update(outletHalls).set({ active: false }).where(eq(outletHalls.id, room.id));

    return { id: room.id };
  });

/**
 * Saves the floor plan editor's hall in one go: its name, size, walls, fixtures and every table.
 * Tables without an id are added and tables left out are removed; a kept table keeps its id and
 * so its QR code. `version` is the plan's as the editor loaded it: after someone else's save it
 * answers PLAN_CHANGED, so an old tab can't remove the tables added since.
 */
const saveHall = writes(PERMISSIONS.hallManage)
  .use(ofRecord('hall'))
  .route({ summary: "Save a hall's whole floor plan with its tables, refusing an older plan" })
  .input(
    Within.extend({
      id: Id,
      version: z.int().min(0),
      name: HallName,
      width: Units,
      depth: Units,
      outline: Outline,
      fixtures: Fixtures,
      bookable: z.boolean(),
      tables: z.array(TableInput).max(300),
    })
      .superRefine(checkOutline)
      .superRefine(checkFixtures)
      .superRefine(checkTables),
  )
  .output(Floor)
  .handler(
    async ({
      input: { id, version, tables, propertyId: _property, ...plan },
      context: { tx, member },
    }) => {
      const room = await loadHall(tx, id);

      const [saved] = await tx
        .update(outletHalls)
        .set({ ...plan, version: sql`${outletHalls.version} + 1` })
        .where(and(eq(outletHalls.id, id), eq(outletHalls.version, version)))
        .returning({ id: outletHalls.id });

      if (!saved) {
        throw fail('PLAN_CHANGED', 'Someone else changed this floor plan. Reload it and try again');
      }

      await saveTables(tx, { id, outletId: room.outletId, orgId: member.orgId }, tables);

      return floorOf(tx, id);
    },
  );

/** Renames a hall or lets guests book it whole, without its floor plan's editor. */
const updateHall = writes(PERMISSIONS.hallManage)
  .use(ofRecord('hall'))
  .route({ summary: 'Rename a hall or set whether guests book it whole' })
  .input(
    Within.extend({
      id: Id,
      name: HallName.optional(),
      translations: NamedTranslations.optional(),
      bookable: z.boolean().optional(),
    }).refine(changesSomething('id', 'propertyId'), NOTHING_TO_CHANGE),
  )
  .output(Hall)
  .handler(async ({ input: { id, propertyId: _property, ...fields }, context: { tx } }) => {
    await loadHall(tx, id);

    // A save from an editor opened before this one is refused, as another editor's would be.
    const [saved] = await tx
      .update(outletHalls)
      .set({ ...fields, version: sql`${outletHalls.version} + 1` })
      .where(eq(outletHalls.id, id))
      .returning(hallColumns);

    return found(saved, 'outlet_hall');
  });

export const hallProcedures = {
  updateHall,
  halls,
  hall,
  addHall,
  removeHall,
  saveHall,
};
