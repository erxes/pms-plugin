import { and, count, eq, gt, gte, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { housekeepingTasks, maintenanceOrders } from '#/db/schema/operations.ts';
import { ROOM_STATES, rooms } from '#/db/schema/property.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { addDays } from '#/lib/dates.ts';
import { reads } from '#/orpc.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { loadProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import { stateOn } from '#/modules/rooms/services/status.ts';
import { Day as DayInput, Id } from '#/lib/validation.ts';
import {
  BOOKERS,
  bookedBy,
  dailyOf,
  Day,
  Outstanding,
  outstandingOf,
  type Period,
  periodEnd,
  totalOf,
} from '../queries/daily.ts';
import { forecast } from './forecast.ts';
import { RoomTypeFigures, roomTypesOf } from '../queries/forecast.ts';
import { sales, staff } from './sales.ts';
import { Source, sourcesOf } from '../queries/sales.ts';
import { channels } from './channels.ts';
import { categorySales } from './categorySales.ts';
import { readiness } from './readiness.ts';

const Counted = z.object({ key: z.string(), count: z.int() });

const amount = (column: Parameters<typeof sql>[1]) =>
  sql<number>`coalesce(sum(${column}), 0)::float8`;

const reservationsWhere = (tx: Tx, propertyId: string, where: ReturnType<typeof and>) =>
  tx
    .select({ count: count() })
    .from(reservations)
    .where(and(eq(reservations.propertyId, propertyId), where))
    .then((rows) => rows[0]?.count ?? 0);

const openWork = async (tx: Tx, propertyId: string, today: string) => {
  const [tasks] = await tx
    .select({ count: count() })
    .from(housekeepingTasks)
    .where(
      and(
        eq(housekeepingTasks.propertyId, propertyId),
        inArray(housekeepingTasks.status, ['open', 'in_progress', 'awaiting_inspection']),
      ),
    );

  const [orders] = await tx
    .select({
      count: count(),
      overdue:
        sql<number>`count(*) filter (where ${maintenanceOrders.plannedEnd} < ${today}::date)`.mapWith(
          Number,
        ),
    })
    .from(maintenanceOrders)
    .where(
      and(
        eq(maintenanceOrders.propertyId, propertyId),
        inArray(maintenanceOrders.status, ['open', 'in_progress']),
      ),
    );

  return {
    housekeepingOpen: tasks?.count ?? 0,
    maintenanceOpen: orders?.count ?? 0,
    maintenanceOverdue: orders?.overdue ?? 0,
  };
};

const overview = reads(PERMISSIONS.view)
  .use(inProperty())
  .route({
    summary:
      "Today's snapshot of a property: occupancy, arrivals, departures, room states, open work; money in minor units",
    description: '`day` and `roomTypes` count sellable rooms; `roomStates` counts every room.',
  })
  .input(z.object({ propertyId: Id }))
  .output(
    z.object({
      today: z.string(),
      currency: z.string(),
      day: Day.omit({ roomRevenue: true, adr: true, revPar: true }),
      roomTypes: z.array(RoomTypeFigures.omit({ roomRevenue: true, adr: true })),
      rates: Day.pick({ roomRevenue: true, adr: true, revPar: true }).nullable(),
      arrivalsDue: z.int(),
      departuresDue: z.int(),
      inHouse: z.int(),
      pending: z.int(),
      unassigned: z.int(),
      roomStates: z.array(Counted),
      housekeepingOpen: z.int(),
      maintenanceOpen: z.int(),
      maintenanceOverdue: z.int(),
      outstanding: Outstanding.nullable(),
    }),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    const property = await loadProperty(tx, input.propertyId);
    const { today, occupancyBase } = await rulesFor(tx, property);

    const states = await tx
      .select({ state: stateOn(today) })
      .from(rooms)
      .where(and(eq(rooms.propertyId, property.id), isNull(rooms.archivedAt)));

    const period = {
      propertyId: property.id,
      from: today,
      to: addDays(today, 1),
      base: occupancyBase,
    };

    const [day] = await dailyOf(tx, period);

    const { roomRevenue, adr, revPar, ...counts } = day ?? {
      day: today,
      rooms: 0,
      outOfOrder: 0,
      available: 0,
      sold: 0,
      overstays: 0,
      roomRevenue: 0,
      occupancy: null,
      adr: null,
      revPar: null,
    };

    return {
      today,
      currency: property.currency,
      day: counts,
      roomTypes: (await roomTypesOf(tx, period)).map(
        ({ roomRevenue: _revenue, adr: _adr, ...type }) => type,
      ),
      rates: member.can(PERMISSIONS.reportView) ? { roomRevenue, adr, revPar } : null,
      outstanding: member.can(PERMISSIONS.folioView) ? await outstandingOf(tx, property.id) : null,
      arrivalsDue: await reservationsWhere(
        tx,
        property.id,
        and(eq(reservations.status, 'confirmed'), lte(reservations.checkIn, today)),
      ),
      departuresDue: await reservationsWhere(
        tx,
        property.id,
        and(eq(reservations.status, 'checked_in'), lte(reservations.checkOut, today)),
      ),
      inHouse: await reservationsWhere(tx, property.id, eq(reservations.status, 'checked_in')),
      pending: await reservationsWhere(
        tx,
        property.id,
        and(eq(reservations.status, 'pending'), gt(reservations.checkOut, today)),
      ),
      unassigned: await reservationsWhere(
        tx,
        property.id,
        and(
          eq(reservations.status, 'confirmed'),
          isNull(reservations.roomId),
          eq(reservations.checkIn, today),
        ),
      ),
      roomStates: ROOM_STATES.map((key) => ({
        key,
        count: states.filter((room) => room.state === key).length,
      })),
      ...(await openWork(tx, property.id, today)),
    };
  });

const Channel = z.object({
  channel: z.string(),
  reservations: z.int(),
  nights: z.int(),
  amount: z.number(),
});

const bookingsOf = async (tx: Tx, period: Required<Omit<Period, 'base'>>) => {
  const arriving = and(
    eq(reservations.propertyId, period.propertyId),
    gte(reservations.checkIn, period.from),
    lt(reservations.checkIn, period.to),
    bookedBy(period.booker, reservations.companyId),
  );

  return {
    channels: await tx
      .select({
        channel: reservations.channel,
        reservations: count(),
        nights: sql<number>`coalesce(sum(${reservations.checkOut} - ${reservations.checkIn}), 0)::int`,
        amount: amount(reservations.totalAmount),
      })
      .from(reservations)
      .where(
        and(arriving, inArray(reservations.status, ['confirmed', 'checked_in', 'checked_out'])),
      )
      .groupBy(reservations.channel),
    statuses: await tx
      .select({ key: reservations.status, count: count() })
      .from(reservations)
      .where(arriving)
      .groupBy(reservations.status),
  };
};

const workOf = async (
  tx: Tx,
  period: Pick<Period, 'propertyId' | 'from' | 'to'>,
  timezone: string,
) => {
  const startOf = (day: string) => sql`(${day}::timestamp at time zone ${timezone})`;
  const { propertyId } = period;
  const from = startOf(period.from);
  const to = startOf(period.to);

  const [cleaning] = await tx
    .select({
      done: count(),
      minutes: sql<
        number | null
      >`(avg(extract(epoch from (${housekeepingTasks.completedAt} - ${housekeepingTasks.startedAt})) / 60))::float8`,
      reopened: sql<number>`coalesce(sum(${housekeepingTasks.reopenedCount}), 0)::int`,
    })
    .from(housekeepingTasks)
    .where(
      and(
        eq(housekeepingTasks.propertyId, propertyId),
        gte(housekeepingTasks.completedAt, from),
        lt(housekeepingTasks.completedAt, to),
      ),
    );

  // Opened counts the orders reported in the period; completed and cost, the ones finished in it.
  const openedIn = sql`${maintenanceOrders.createdAt} >= ${from} and ${maintenanceOrders.createdAt} < ${to}`;
  const completedIn = sql`${maintenanceOrders.completedAt} >= ${from} and ${maintenanceOrders.completedAt} < ${to}`;

  const [repairs] = await tx
    .select({
      opened: sql<number>`(count(*) filter (where ${openedIn}))::int`,
      completed: sql<number>`(count(*) filter (where ${completedIn}))::int`,
      cost: sql<number>`coalesce(sum(${maintenanceOrders.costAmount}) filter (where ${completedIn}), 0)::float8`,
    })
    .from(maintenanceOrders)
    .where(and(eq(maintenanceOrders.propertyId, propertyId), or(openedIn, completedIn)));

  return {
    housekeeping: {
      done: cleaning?.done ?? 0,
      // No cleaning with a known start leaves the average unknown, not zero.
      averageMinutes: cleaning?.minutes == null ? null : Math.round(cleaning.minutes),
      reopened: cleaning?.reopened ?? 0,
    },
    maintenance: {
      opened: repairs?.opened ?? 0,
      completed: repairs?.completed ?? 0,
      cost: repairs?.cost ?? 0,
    },
  };
};

const summary = reads(PERMISSIONS.reportView)
  .use(inProperty())
  .route({
    summary:
      'Report a property over YYYY-MM-DD from..to (inclusive, max 366 days): occupancy, revenue in minor units, work',
  })
  .input(
    z.object({
      propertyId: Id,
      from: DayInput,
      to: DayInput,
      /** Company bookings only, individual ones only, or both. */
      booker: z.enum(BOOKERS).default('all'),
    }),
  )
  .output(
    z.object({
      currency: z.string(),
      days: z.array(Day),
      total: Day.omit({ day: true }),
      /** The reservations arriving in the period, by channel: their count, nights and amount booked. */
      channels: z.array(Channel),
      /** The reservations arriving in the period, by status. */
      statuses: z.array(Counted),
      revenue: z.array(Source),
      housekeeping: z.object({
        done: z.int(),
        averageMinutes: z.int().nullable(),
        reopened: z.int(),
      }),
      maintenance: z.object({ opened: z.int(), completed: z.int(), cost: z.number() }),
    }),
  )
  .handler(async ({ input, context: { tx } }) => {
    const end = periodEnd(input.from, input.to);
    const property = await loadProperty(tx, input.propertyId);
    const { occupancyBase } = await rulesFor(tx, property);
    const period = { propertyId: property.id, from: input.from, to: end, booker: input.booker };
    const days = await dailyOf(tx, { ...period, base: occupancyBase });

    return {
      currency: property.currency,
      days,
      total: totalOf(days, occupancyBase),
      ...(await bookingsOf(tx, period)),
      revenue: await sourcesOf(tx, period),
      ...(await workOf(tx, period, property.timezone)),
    };
  });

export const reportProcedures = {
  overview,
  summary,
  channels,
  forecast,
  sales,
  categorySales,
  staff,
  readiness,
};
