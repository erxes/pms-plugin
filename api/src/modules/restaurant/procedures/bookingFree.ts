import { and, asc, eq, gt, inArray, lt, ne } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { outletHalls, outletTables } from '#/db/schema/restaurant.ts';
import { tableBookings } from '#/db/schema/tableBookings.ts';
import { reads } from '#/orpc.ts';
import { Id } from '#/lib/validation.ts';
import { inOutlet, ofRecord, Within } from '#/modules/access/scope.ts';
import { HOLDING, outletHours, withinHours } from '../rules/bookings.ts';

const FreeTable = z.object({
  id: z.string(),
  name: z.string(),
  hallId: z.string(),
  hallName: z.string(),
  seats: z.int(),
  /** No booking holds it then. */
  free: z.boolean(),
  /** It seats the party on its own. */
  fits: z.boolean(),
});

const FreeHall = z.object({
  id: z.string(),
  name: z.string(),
  bookable: z.boolean(),
  seats: z.int(),
  /** No booking holds any of it then, so it can be booked whole. */
  free: z.boolean(),
  fits: z.boolean(),
});

/**
 * An outlet's tables and halls, each free or not from `startsAt` for its booking length or the
 * minutes asked, and whether each seats the party; and whether the outlet is open then. `except`
 * leaves one booking out, to move it.
 */
export const freeProcedure = reads(PERMISSIONS.tableBookingView)
  .use(ofRecord('outlet', 'outletId'))
  .use(inOutlet('outlet', 'outletId'))
  .route({ summary: "Show which of an outlet's tables are free for a party at a time" })
  .input(
    Within.extend({
      outletId: Id,
      startsAt: z.coerce.date(),
      minutes: z.int().min(15).max(720).optional(),
      partySize: z.int().min(1).max(500),
      except: Id.optional(),
    }),
  )
  .output(
    z.object({
      startsAt: z.date(),
      endsAt: z.date(),
      withinHours: z.boolean(),
      tables: z.array(FreeTable),
      halls: z.array(FreeHall),
    }),
  )
  .handler(async ({ input, context: { tx } }) => {
    const outlet = await outletHours(tx, input.outletId);

    const endsAt = new Date(
      input.startsAt.getTime() + (input.minutes ?? outlet.bookingMinutes) * 60_000,
    );

    const [halls, tables, held] = await Promise.all([
      tx
        .select({ id: outletHalls.id, name: outletHalls.name, bookable: outletHalls.bookable })
        .from(outletHalls)
        .where(and(eq(outletHalls.outletId, outlet.id), eq(outletHalls.active, true)))
        .orderBy(asc(outletHalls.sort), asc(outletHalls.createdAt)),
      tx
        .select({
          id: outletTables.id,
          name: outletTables.name,
          hallId: outletTables.hallId,
          hallName: outletHalls.name,
          seats: outletTables.seats,
        })
        .from(outletTables)
        .innerJoin(outletHalls, eq(outletHalls.id, outletTables.hallId))
        .where(and(eq(outletTables.outletId, outlet.id), eq(outletTables.active, true)))
        .orderBy(asc(outletHalls.sort), asc(outletTables.y), asc(outletTables.x)),
      tx
        .select({
          hallId: tableBookings.hallId,
          tableIds: tableBookings.tableIds,
          wholeHall: tableBookings.wholeHall,
        })
        .from(tableBookings)
        .where(
          and(
            eq(tableBookings.outletId, outlet.id),
            inArray(tableBookings.status, [...HOLDING]),
            lt(tableBookings.startsAt, endsAt),
            gt(tableBookings.endsAt, input.startsAt),
            input.except ? ne(tableBookings.id, input.except) : undefined,
          ),
        ),
    ]);

    const busyHalls = new Set(held.map((booking) => booking.hallId));
    const wholeHalls = new Set(held.filter((b) => b.wholeHall).map((b) => b.hallId));
    const busyTables = new Set(held.flatMap((booking) => booking.tableIds));

    const seatsIn = (hallId: string) =>
      tables.filter((table) => table.hallId === hallId).reduce((sum, t) => sum + t.seats, 0);

    return {
      startsAt: input.startsAt,
      endsAt,
      withinHours: withinHours(outlet, input.startsAt, endsAt),
      tables: tables.map((table) => ({
        ...table,
        free: !wholeHalls.has(table.hallId) && !busyTables.has(table.id),
        fits: table.seats >= input.partySize,
      })),
      halls: halls.map((hall) => ({
        ...hall,
        seats: seatsIn(hall.id),
        free: !busyHalls.has(hall.id),
        fits: seatsIn(hall.id) >= input.partySize,
      })),
    };
  });
