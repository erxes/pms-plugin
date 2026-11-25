import { and, count, eq, gt, gte, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { folioItems, folios } from '#/db/schema/folios.ts';
import { housekeepingTasks, maintenanceOrders } from '#/db/schema/operations.ts';
import { ROOM_STATES, rooms } from '#/db/schema/property.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { addDays, daysBetween } from '#/lib/dates.ts';
import { reads } from '#/orpc.ts';
import { loadProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import { stateOn } from '#/modules/rooms/services/status.ts';
import { Day as DayInput, Id } from '#/lib/validation.ts';
import {
  dailyOf,
  Day,
  figuresOf,
  Outstanding,
  outstandingOf,
  type Period,
} from '../queries/daily.ts';
import { fail } from '#/lib/errors.ts';

const Counted = z.object({ key: z.string(), count: z.int() });

const amount = (column: Parameters<typeof sql>[1]) =>
  sql<number>`coalesce(sum(${column}), 0)::float8`;

const reservationsWhere = (tx: Tx, propertyId: string, where: ReturnType<typeof and>) =>
  tx
    .select({ count: count() })
    .from(reservations)
    .where(and(eq(reservations.propertyId, propertyId), where))
    .then((rows) => rows[0]?.count ?? 0);

const openWork = async (tx: Tx, propertyId: string) => {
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
    .select({ count: count() })
    .from(maintenanceOrders)
    .where(
      and(
        eq(maintenanceOrders.propertyId, propertyId),
        inArray(maintenanceOrders.status, ['open', 'in_progress']),
      ),
    );

  return { housekeepingOpen: tasks?.count ?? 0, maintenanceOpen: orders?.count ?? 0 };
};

const overview = reads(PERMISSIONS.view)
  .route({
    summary:
      "Today's snapshot of a property: occupancy, arrivals, departures, room states, open work; money in minor units",
  })
  .input(z.object({ propertyId: Id }))
  .output(
    z.object({
      today: z.string(),
      currency: z.string(),
      day: Day.omit({ roomRevenue: true, adr: true, revPar: true }),
      rates: Day.pick({ roomRevenue: true, adr: true, revPar: true }).nullable(),
      arrivalsDue: z.int(),
      departuresDue: z.int(),
      inHouse: z.int(),
      pending: z.int(),
      unassigned: z.int(),
      roomStates: z.array(Counted),
      housekeepingOpen: z.int(),
      maintenanceOpen: z.int(),
      outstanding: Outstanding.nullable(),
    }),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    const property = await loadProperty(tx, input.propertyId);
    const { today, occupancyBase } = await rulesFor(tx, member, property);

    const states = await tx
      .select({ state: stateOn(today) })
      .from(rooms)
      .where(eq(rooms.propertyId, property.id));

    const [day] = await dailyOf(tx, {
      propertyId: property.id,
      from: today,
      to: addDays(today, 1),
      base: occupancyBase,
    });

    const { roomRevenue, adr, revPar, ...counts } = day ?? {
      day: today,
      rooms: 0,
      outOfOrder: 0,
      sold: 0,
      roomRevenue: 0,
      occupancy: 0,
      adr: 0,
      revPar: 0,
    };

    return {
      today,
      currency: property.currency,
      day: counts,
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
          gt(reservations.checkOut, today),
        ),
      ),
      roomStates: ROOM_STATES.map((key) => ({
        key,
        count: states.filter((room) => room.state === key).length,
      })),
      ...(await openWork(tx, property.id)),
    };
  });

const Channel = z.object({
  channel: z.string(),
  reservations: z.int(),
  nights: z.int(),
  amount: z.number(),
});

const Revenue = z.object({ kind: z.string(), amount: z.number() });

const bookingsOf = async (tx: Tx, propertyId: string, from: string, to: string) => {
  const arriving = and(
    eq(reservations.propertyId, propertyId),
    gte(reservations.checkIn, from),
    lt(reservations.checkIn, to),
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
      minutes: sql<number>`coalesce(avg(extract(epoch from (${housekeepingTasks.completedAt} - ${housekeepingTasks.startedAt})) / 60), 0)::float8`,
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
      averageMinutes: Math.round(cleaning?.minutes ?? 0),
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
  .route({
    summary:
      'Report a property over YYYY-MM-DD from..to (inclusive, max 366 days): occupancy, revenue in minor units, work',
  })
  .input(z.object({ propertyId: Id, from: DayInput, to: DayInput }))
  .output(
    z.object({
      currency: z.string(),
      days: z.array(Day),
      total: Day.omit({ day: true }),
      channels: z.array(Channel),
      statuses: z.array(Counted),
      revenue: z.array(Revenue),
      housekeeping: z.object({ done: z.int(), averageMinutes: z.int(), reopened: z.int() }),
      maintenance: z.object({ opened: z.int(), completed: z.int(), cost: z.number() }),
    }),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    const end = addDays(input.to, 1);
    const length = daysBetween(input.from, end);

    if (length < 1 || length > 366)
      throw fail('TOO_MANY_DAYS', 'A report covers 1 to 366 days', { max: 366 });

    const property = await loadProperty(tx, input.propertyId);
    const { occupancyBase } = await rulesFor(tx, member, property);
    const period = { propertyId: property.id, from: input.from, to: end };
    const days = await dailyOf(tx, { ...period, base: occupancyBase });

    const sums = days.reduce(
      (sum, day) => ({
        rooms: sum.rooms + day.rooms,
        outOfOrder: sum.outOfOrder + day.outOfOrder,
        sold: sum.sold + day.sold,
        roomRevenue: sum.roomRevenue + day.roomRevenue,
      }),
      { rooms: 0, outOfOrder: 0, sold: 0, roomRevenue: 0 },
    );

    return {
      currency: property.currency,
      days,
      total: { ...sums, ...figuresOf(sums, occupancyBase) },
      ...(await bookingsOf(tx, property.id, input.from, end)),
      revenue: await tx
        .select({ kind: folioItems.kind, amount: amount(folioItems.amount) })
        .from(folioItems)
        .innerJoin(folios, eq(folios.id, folioItems.folioId))
        .where(
          and(
            eq(folios.propertyId, property.id),
            isNull(folioItems.voidedAt),
            gte(folioItems.serviceDate, input.from),
            lt(folioItems.serviceDate, end),
          ),
        )
        .groupBy(folioItems.kind),
      ...(await workOf(tx, period, property.timezone)),
    };
  });

export const reportProcedures = { overview, summary };
