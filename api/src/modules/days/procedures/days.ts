import { createSelectSchema } from 'drizzle-zod';
import { and, desc, eq, getTableColumns, gte, lte } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { dayCloses } from '#/db/schema/dayCloses.ts';
import { Day, Id } from '#/lib/validation.ts';
import { reads } from '#/orpc.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { periodEnd } from '#/modules/reports/queries/daily.ts';

const { orgId: _org, updatedAt: _updated, ...columns } = getTableColumns(dayCloses);

const ClosedDay = createSelectSchema(dayCloses).omit({ orgId: true, updatedAt: true });

const list = reads(PERMISSIONS.reportView)
  .use(inProperty())
  .route({
    summary:
      'List the days a property closed over YYYY-MM-DD from..to (inclusive, max 366 days), newest first: rooms, sales and money in minor units as they stood at the close',
  })
  .input(z.object({ propertyId: Id, from: Day, to: Day }))
  .output(z.object({ currency: z.string(), days: z.array(ClosedDay) }))
  .handler(async ({ input, context: { tx } }) => {
    periodEnd(input.from, input.to);
    const property = await loadProperty(tx, input.propertyId);

    return {
      currency: property.currency,
      days: await tx
        .select(columns)
        .from(dayCloses)
        .where(
          and(
            eq(dayCloses.propertyId, property.id),
            gte(dayCloses.day, input.from),
            lte(dayCloses.day, input.to),
          ),
        )
        .orderBy(desc(dayCloses.day)),
    };
  });

export const dayProcedures = { list };
