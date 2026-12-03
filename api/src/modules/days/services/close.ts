import { and, eq, inArray, isNull, lte, max, sql } from 'drizzle-orm';
import { type Tx, withOrg } from '#/db/client.ts';
import { dayCloses } from '#/db/schema/dayCloses.ts';
import { folioItems, folioPayments, folios } from '#/db/schema/folios.ts';
import { properties } from '#/db/schema/property.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { CORE_ACTOR } from '#/lib/actors.ts';
import { addDays, timeIn, todayIn } from '#/lib/dates.ts';
import { fail } from '#/lib/errors.ts';
import { inOrder } from '#/lib/sequence.ts';
import { dailyOf } from '#/modules/reports/queries/daily.ts';
import { lockReservation } from '#/modules/reservations/models/model.ts';
import { markNoShow, noShowFee } from '#/modules/reservations/procedures/lifecycle.ts';
import { settingsOf } from '#/modules/settings/procedures/settings.ts';

/** A property that missed closes catches up on this many days at most, the latest ones. */
const MOST_DAYS = 7;

/** Guests marked no-show in one close, at most; the next close takes the rest. */
const MOST_NO_SHOWS = 200;

type Property = Pick<typeof properties.$inferSelect, 'id' | 'timezone'>;

type Rules = Awaited<ReturnType<typeof settingsOf>>;

/** The last day whose closing hour has passed: yesterday after it, the day before until then. */
export const lastClosable = (timezone: string, closesAt: string, now: Date) =>
  addDays(todayIn(timezone, now), timeIn(timezone, now) >= closesAt ? -1 : -2);

const daysToClose = async (tx: Tx, property: Property, last: string) => {
  const latest = await closedThrough(tx, property.id);
  const after = latest ? addDays(latest, 1) : last;
  const earliest = addDays(last, 1 - MOST_DAYS);
  const days: string[] = [];

  for (let day = after > earliest ? after : earliest; day <= last; day = addDays(day, 1)) {
    days.push(day);
  }

  return days;
};

const markNoShows = async (
  tx: Tx,
  orgId: string,
  property: Property,
  day: string,
  rules: Rules,
) => {
  const missed = await tx
    .select({ id: reservations.id })
    .from(reservations)
    .where(
      and(
        eq(reservations.propertyId, property.id),
        eq(reservations.status, 'confirmed'),
        lte(reservations.checkIn, day),
        isNull(reservations.archivedAt),
      ),
    )
    .limit(MOST_NO_SHOWS);

  await inOrder(missed, async ({ id }) => {
    const reservation = await lockReservation(tx, id);

    if (reservation.status !== 'confirmed') return;

    // Closing a day is erxes's own doing, with no member behind it.
    await markNoShow(tx, { orgId, userId: CORE_ACTOR }, reservation, {
      fee: noShowFee(reservation, rules.noShowCharge),
      today: day,
    });
  });
};

const money = (column: Parameters<typeof sql>[1]) =>
  sql<number>`coalesce(sum(${column}), 0)::float8`.mapWith(Number);

const figuresOf = async (tx: Tx, property: Property, day: string, rules: Rules) => {
  const [rooms] = await dailyOf(tx, {
    propertyId: property.id,
    from: day,
    to: addDays(day, 1),
    base: rules.occupancyBase,
  });

  const [charged] = await tx
    .select({ amount: money(folioItems.amount) })
    .from(folioItems)
    .innerJoin(folios, eq(folios.id, folioItems.folioId))
    .where(
      and(
        eq(folios.propertyId, property.id),
        eq(folioItems.serviceDate, day),
        isNull(folioItems.voidedAt),
      ),
    );

  const [paid] = await tx
    .select({ amount: money(sql`${folioPayments.paidAmount} - ${folioPayments.refundedAmount}`) })
    .from(folioPayments)
    .innerJoin(folios, eq(folios.id, folioPayments.folioId))
    .where(
      and(
        eq(folios.propertyId, property.id),
        inArray(folioPayments.status, ['paid', 'refunded']),
        sql`(${folioPayments.createdAt} at time zone ${property.timezone})::date = ${day}::date`,
      ),
    );

  const [guests] = await tx
    .select({
      arrivals: sql<number>`count(*) filter (where ${reservations.checkIn} = ${day} and ${reservations.status} in ('checked_in', 'checked_out'))::int`,
      departures: sql<number>`count(*) filter (where ${reservations.checkOut} = ${day} and ${reservations.status} = 'checked_out')::int`,
      noShows: sql<number>`count(*) filter (where ${reservations.checkIn} = ${day} and ${reservations.status} = 'no_show')::int`,
    })
    .from(reservations)
    .where(eq(reservations.propertyId, property.id));

  return {
    rooms: rooms?.available ?? 0,
    sold: rooms?.sold ?? 0,
    roomRevenue: Math.round(rooms?.roomRevenue ?? 0),
    revenue: charged?.amount ?? 0,
    paid: paid?.amount ?? 0,
    arrivals: guests?.arrivals ?? 0,
    departures: guests?.departures ?? 0,
    noShows: guests?.noShows ?? 0,
  };
};

const closeDay = async (tx: Tx, orgId: string, property: Property, day: string, rules: Rules) => {
  if (rules.autoNoShow) await markNoShows(tx, orgId, property, day, rules);

  const closed = await tx
    .insert(dayCloses)
    .values({ orgId, propertyId: property.id, day, ...(await figuresOf(tx, property, day, rules)) })
    .onConflictDoNothing()
    .returning({ id: dayCloses.id });

  return closed.length;
};

/**
 * Closes each open property's days whose closing hour has passed, as Mews does: no night audit
 * to run by hand. A close marks the guests who never came as no-shows when the hotel asks it to,
 * keeps the day's figures and locks its charges.
 */
export const closeDays = (orgId: string, now = new Date()) =>
  withOrg(orgId, async (tx) => {
    const defaults = await settingsOf(tx, orgId);

    const open = await tx
      .select({
        id: properties.id,
        timezone: properties.timezone,
        dayClosesAt: properties.dayClosesAt,
        autoNoShow: properties.autoNoShow,
      })
      .from(properties)
      .where(isNull(properties.archivedAt));

    let closed = 0;

    await inOrder(open, async (property) => {
      const rules = {
        ...defaults,
        dayClosesAt: property.dayClosesAt ?? defaults.dayClosesAt,
        autoNoShow: property.autoNoShow ?? defaults.autoNoShow,
      };

      const days = await daysToClose(
        tx,
        property,
        lastClosable(property.timezone, rules.dayClosesAt, now),
      );

      await inOrder(days, async (day) => {
        closed += await closeDay(tx, orgId, property, day, rules);
      });
    });

    return closed;
  });

/** The latest day a property has closed, or null before its first close. */
export const closedThrough = async (tx: Tx, propertyId: string) => {
  const [latest] = await tx
    .select({ day: max(dayCloses.day) })
    .from(dayCloses)
    .where(eq(dayCloses.propertyId, propertyId));

  return latest?.day ?? null;
};

/** Refuses a change to a charge on a day the property has closed: post a correction today. */
export const assertDayOpen = async (tx: Tx, propertyId: string, day: string) => {
  const through = await closedThrough(tx, propertyId);

  if (through && day <= through) {
    throw fail('DAY_CLOSED', `${day} is closed; post the correction on a later day`, {
      closedThrough: through,
    });
  }
};
