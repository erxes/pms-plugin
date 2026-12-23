import { createSelectSchema } from 'drizzle-zod';
import { and, asc, desc, eq, getTableColumns, gte, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import {
  AuditCheck,
  CHECK_KINDS,
  CheckItem,
  DayException,
  dayCloseAttempts,
  dayCloses,
  EXCEPTION_KINDS,
  Reconciliation,
} from '#/db/schema/dayCloses.ts';
import { withOrg } from '#/db/client.ts';
import { fail } from '#/lib/errors.ts';
import { drawerShifts } from '#/db/schema/shifts.ts';
import { Day, Id } from '#/lib/validation.ts';
import { callsCore, reads } from '#/orpc.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { Day as DailyFigures, periodEnd } from '#/modules/reports/queries/daily.ts';
import { Shift } from '#/modules/shifts/models/model.ts';
import { describeShifts } from '#/modules/shifts/services/shifts.ts';
import { auditOf, checkPage, closeByHand } from '../services/audit.ts';
import { nightProcedures } from './nights.ts';

const { orgId: _org, updatedAt: _updated, ...columns } = getTableColumns(dayCloses);

const ClosedDay = createSelectSchema(dayCloses, {
  exceptions: z.array(DayException),
  reconciliation: Reconciliation.nullable(),
}).omit({ orgId: true, updatedAt: true });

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

/**
 * The day's figures: rooms to sell and sold, their revenue and its ratios, all the day charged and
 * was paid, the restaurant's sales charged on folios, and the guests who came, went or never came.
 */
const Figures = ClosedDay.pick({
  rooms: true,
  sold: true,
  overstays: true,
  roomRevenue: true,
  revenue: true,
  paid: true,
  arrivals: true,
  departures: true,
  noShows: true,
})
  .extend(DailyFigures.pick({ occupancy: true, adr: true, revPar: true }).shape)
  .extend({ restaurant: z.number() });

const Attempt = createSelectSchema(dayCloseAttempts, { reasons: z.array(AuditCheck) }).pick({
  id: true,
  attemptedBy: true,
  closed: true,
  reasons: true,
  createdAt: true,
});

const audit = reads(PERMISSIONS.dayClose)
  .use(inProperty())
  .route({
    summary:
      'The night audit of a property’s YYYY-MM-DD, by default the day after the last close: its close if it has one, whether it is locked, its figures and reconciliation in minor units, while it is open the mandatory checks and what still stands open at its end, the exceptions a close keeps and each attempt at closing it. `behind` counts the ended days still open',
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
      /**
       * Whether the day takes no more changes: it has a close, or a later day closed. A day before
       * the property's first close locks with it and has no close of its own.
       */
      locked: z.boolean(),
      behind: z.int(),
      dayClosesAt: z.string(),
      autoNoShow: z.boolean(),
      close: ClosedDay.nullable(),
      figures: Figures,
      checks: z.array(AuditCheck),
      reconciliation: Reconciliation,
      exceptions: z.array(DayException),
      attempts: z.array(Attempt),
      reopenAsked: z
        .object({ id: Id, requestedBy: z.string(), reason: z.string(), createdAt: z.date() })
        .nullable(),
    }),
  )
  .handler(({ input, context: { tx } }) => auditOf(tx, input.propertyId, input.day));

const checkItems = reads(PERMISSIONS.dayClose)
  .use(inProperty())
  .route({
    summary:
      'Page the records one night audit check names on a property’s YYYY-MM-DD, as they stand now, 50 at a time: pass the last page’s `nextCursor` for the next (null: no more). Reservations and folios carry their stay’s dates',
  })
  .input(
    z.object({
      propertyId: Id,
      day: Day,
      kind: z.enum(CHECK_KINDS),
      cursor: z.string().regex(/^\d+$/).max(9).optional(),
    }),
  )
  .output(z.object({ items: z.array(CheckItem), nextCursor: z.string().nullable() }))
  .handler(({ input, context: { tx } }) => checkPage(tx, input));

const close = callsCore(PERMISSIONS.dayClose)
  .use(inProperty())
  .route({
    summary:
      'Run the night audit: close YYYY-MM-DD, the day after the last close, once it has ended and every mandatory check passes. `acknowledged` names the exceptions the member reviewed; every one the close finds must be in it. Marks no-shows when the property asks to and locks the day’s charges. A refused attempt is kept with the checks that failed',
  })
  .input(
    z.object({
      propertyId: Id,
      day: Day,
      acknowledged: z.array(z.enum(EXCEPTION_KINDS)).max(EXCEPTION_KINDS.length).default([]),
    }),
  )
  .output(ClosedDay)
  .handler(async ({ input, context: { member } }) => {
    // A refused attempt is kept, so its transaction commits before the refusal is thrown.
    const outcome = await withOrg(member.orgId, (tx) => closeByHand(tx, member, input));

    if ('refused' in outcome) {
      throw fail('DAY_NOT_READY', 'Clear the mandatory checks before closing the day', {
        checks: outcome.refused.map((check) => check.kind),
      });
    }

    return outcome.closed;
  });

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

export const dayProcedures = { list, shifts, audit, checkItems, close, ...nightProcedures };
