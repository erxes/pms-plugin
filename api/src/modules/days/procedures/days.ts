import { createSelectSchema } from 'drizzle-zod';
import { and, asc, desc, eq, getTableColumns, gte, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { dayCloses } from '#/db/schema/dayCloses.ts';
import { drawerShifts } from '#/db/schema/shifts.ts';
import { Day, Id, Text } from '#/lib/validation.ts';
import { reads, writes } from '#/orpc.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { periodEnd } from '#/modules/reports/queries/daily.ts';
import { Shift } from '#/modules/shifts/models/model.ts';
import { describeShifts } from '#/modules/shifts/services/shifts.ts';
import { auditOf, closeByHand, reopenDay } from '../services/audit.ts';
import { AuditCheck } from '../services/checks.ts';

const { orgId: _org, updatedAt: _updated, ...columns } = getTableColumns(dayCloses);

const ClosedDay = createSelectSchema(dayCloses).omit({ orgId: true, updatedAt: true });

const list = reads(PERMISSIONS.reportView)
  .use(inProperty())
  .route({
    summary:
      'List the closes of a property’s days over YYYY-MM-DD from..to (inclusive, max 366 days), newest first: rooms, sales and money in minor units as they stood at the close, who closed it (null: the hourly close) and, for a reopened close, who reopened it and why',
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
        .orderBy(desc(dayCloses.day), desc(dayCloses.createdAt)),
    };
  });

const Figures = ClosedDay.pick({
  rooms: true,
  sold: true,
  roomRevenue: true,
  revenue: true,
  paid: true,
  arrivals: true,
  departures: true,
  noShows: true,
});

const audit = reads(PERMISSIONS.dayClose)
  .use(inProperty())
  .route({
    summary:
      'The night audit of a property’s YYYY-MM-DD, by default the day after the last close: its close if it has one, its figures in minor units and what still stands open at its end. A check that blocks stops the audit until it is cleared',
  })
  .input(z.object({ propertyId: Id, day: Day.optional() }))
  .output(
    z.object({
      currency: z.string(),
      day: Day,
      today: Day,
      lastClosable: Day,
      nextDay: Day,
      closedThrough: Day.nullable(),
      dayClosesAt: z.string(),
      autoNoShow: z.boolean(),
      close: ClosedDay.nullable(),
      figures: Figures,
      checks: z.array(AuditCheck),
    }),
  )
  .handler(({ input, context: { tx } }) => auditOf(tx, input.propertyId, input.day));

const close = writes(PERMISSIONS.dayClose)
  .use(inProperty())
  .route({
    summary:
      'Run the night audit: close YYYY-MM-DD, the day after the last close, once it has ended and its cash shifts are closed. Marks no-shows when the property asks to and locks the day’s charges',
  })
  .input(z.object({ propertyId: Id, day: Day }))
  .output(ClosedDay)
  .handler(({ input, context: { tx, member } }) =>
    closeByHand(tx, member, input.propertyId, input.day),
  );

const reopen = writes(PERMISSIONS.dayReopen)
  .use(inProperty())
  .route({
    summary:
      'Reopen the latest closed day with a reason, so its charges can change. The hourly close leaves it: run the night audit to close it again',
  })
  .input(z.object({ propertyId: Id, day: Day, reason: Text.min(1) }))
  .output(ClosedDay)
  .handler(({ input, context: { tx, member } }) => reopenDay(tx, member, input));

const shifts = reads([PERMISSIONS.reportView, PERMISSIONS.dayClose])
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

export const dayProcedures = { list, shifts, audit, close, reopen };
