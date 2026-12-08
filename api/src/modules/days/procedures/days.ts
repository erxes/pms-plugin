import { createSelectSchema } from 'drizzle-zod';
import { and, asc, desc, eq, getTableColumns, gte, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { dayCloses } from '#/db/schema/dayCloses.ts';
import { drawerShifts } from '#/db/schema/shifts.ts';
import { Day, Id } from '#/lib/validation.ts';
import { reads } from '#/orpc.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { periodEnd } from '#/modules/reports/queries/daily.ts';
import { Shift } from '#/modules/shifts/models/model.ts';
import { describeShifts } from '#/modules/shifts/services/shifts.ts';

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

const shifts = reads(PERMISSIONS.reportView)
  .use(inProperty())
  .route({
    summary:
      "List the cash drawer shifts opened on a property's local YYYY-MM-DD, oldest first: who held each, both counts and the money it took per method in minor units",
  })
  .input(z.object({ propertyId: Id, day: Day }))
  .output(z.object({ currency: z.string(), shifts: z.array(Shift) }))
  .handler(async ({ input, context: { tx } }) => {
    const property = await loadProperty(tx, input.propertyId);

    const rows = await tx
      .select()
      .from(drawerShifts)
      .where(
        and(
          eq(drawerShifts.propertyId, property.id),
          sql`(${drawerShifts.openedAt} at time zone ${property.timezone})::date = ${input.day}`,
        ),
      )
      .orderBy(asc(drawerShifts.openedAt));

    return { currency: property.currency, shifts: await describeShifts(tx, rows) };
  });

export const dayProcedures = { list, shifts };
