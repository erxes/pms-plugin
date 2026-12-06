import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { outletItems, outlets } from '#/db/schema/restaurant.ts';
import { reads, writes } from '#/orpc.ts';
import { found } from '#/lib/errors.ts';
import { Id } from '#/lib/validation.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { inPropertyOf } from '../models/model.ts';

/**
 * Puts a property's menu lines on sale or takes them off, many at once. A line the property does
 * not have is NOT_FOUND, and none changes.
 */
const setActive = writes(PERMISSIONS.outletManage)
  .use(inProperty())
  .route({ summary: "Put a property's menu lines on sale or take them off, many at once" })
  .input(z.object({ propertyId: Id, ids: z.array(Id).min(1).max(500), active: z.boolean() }))
  .output(z.object({ ids: z.array(z.string()) }))
  .handler(async ({ input, context: { tx } }) => {
    const saved = await tx
      .update(outletItems)
      .set({ active: input.active })
      .where(and(inArray(outletItems.id, input.ids), inPropertyOf(tx, input.propertyId)))
      .returning({ id: outletItems.id });

    if (saved.length !== new Set(input.ids).size) found(undefined, 'outlet_item');

    return { ids: saved.map((item) => item.id) };
  });

/** How many menu lines each erxes category has across a property's outlets. */
const categoryCounts = reads(PERMISSIONS.view)
  .use(inProperty())
  .route({ summary: "Count a property's menu dishes in each erxes product category" })
  .input(z.object({ propertyId: Id }))
  .output(z.array(z.object({ categoryId: z.string(), count: z.int() })))
  .handler(({ input, context: { tx } }) =>
    tx
      .select({
        categoryId: sql<string>`${outletItems.categoryId}`,
        count: sql`count(*)`.mapWith(Number),
      })
      .from(outletItems)
      .innerJoin(outlets, eq(outlets.id, outletItems.outletId))
      .where(
        and(eq(outlets.propertyId, input.propertyId), sql`${outletItems.categoryId} is not null`),
      )
      .groupBy(outletItems.categoryId),
  );

export const menuSaleProcedures = { categoryCounts, setActive };
