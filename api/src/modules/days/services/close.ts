import { and, eq, gt, inArray, isNotNull, isNull, lte, max, min, sql } from 'drizzle-orm';
import { type Tx, withOrg } from '#/db/client.ts';
import {
  type AuditCheck,
  dayCloseAttempts,
  dayCloses,
  type EXCEPTION_KINDS,
} from '#/db/schema/dayCloses.ts';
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
import { type PropertySettingsRow, settingsFor } from '#/modules/settings/services/settings.ts';
import { checksOf, failing } from './checks.ts';
import { exceptionsOf, reconcile } from './reconcile.ts';

type ExceptionKind = (typeof EXCEPTION_KINDS)[number];

/** A property that missed closes catches up on this many days at most, the latest ones. */
const MOST_DAYS = 7;

/** Guests marked no-show in one close, at most; the next close takes the rest. */
const MOST_NO_SHOWS = 200;

type Property = Pick<typeof properties.$inferSelect, 'id' | 'timezone'>;

type Rules = Pick<
  PropertySettingsRow,
  'noShowCharge' | 'occupancyBase' | 'autoNoShow' | 'cashShifts'
>;

/** The last day whose closing hour has passed: yesterday after it, the day before until then. */
export const lastClosable = (timezone: string, closesAt: string, now: Date) =>
  addDays(todayIn(timezone, now), timeIn(timezone, now) >= closesAt ? -1 : -2);

/** The first day a member reopened that no close has taken again: only a member closes it. */
export const reopenedAfter = async (tx: Tx, propertyId: string, latest: string | null) => {
  const [first] = await tx
    .select({ day: min(dayCloses.day) })
    .from(dayCloses)
    .where(
      and(
        eq(dayCloses.propertyId, propertyId),
        isNotNull(dayCloses.reopenedAt),
        latest ? gt(dayCloses.day, latest) : undefined,
      ),
    );

  return first?.day ?? null;
};

const daysToClose = async (tx: Tx, property: Property, last: string) => {
  const latest = await closedThrough(tx, property.id);
  const reopened = await reopenedAfter(tx, property.id, latest);
  const after = latest ? addDays(latest, 1) : last;
  const earliest = addDays(last, 1 - MOST_DAYS);
  const days: string[] = [];

  for (let day = after > earliest ? after : earliest; day <= last; day = addDays(day, 1)) {
    if (reopened && day >= reopened) break;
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
      fee: await noShowFee(tx, reservation, rules.noShowCharge),
      today: day,
    });
  });
};

const money = (column: Parameters<typeof sql>[1]) =>
  sql<number>`coalesce(sum(${column}), 0)::float8`.mapWith(Number);

export const figuresOf = async (tx: Tx, property: Property, day: string, rules: Rules) => {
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
    overstays: rooms?.overstays ?? 0,
    roomRevenue: Math.round(rooms?.roomRevenue ?? 0),
    revenue: charged?.amount ?? 0,
    paid: paid?.amount ?? 0,
    arrivals: guests?.arrivals ?? 0,
    departures: guests?.departures ?? 0,
    noShows: guests?.noShows ?? 0,
  };
};

/** What a close comes to: the day closed, refused by the checks that failed, or closed already. */
export type CloseOutcome =
  | { closed: typeof dayCloses.$inferSelect }
  | { refused: AuditCheck[] }
  | { already: true };

interface Attempt {
  /** The member who runs the night audit, or null for the hourly job. */
  by: string | null;
  /**
   * The exceptions the member saw and confirmed; any other refuses the close with
   * `EXCEPTIONS_NOT_ACKNOWLEDGED`. The job, which no one watches, passes null and closes past them.
   */
  acknowledged: readonly ExceptionKind[] | null;
}

const record =
  (tx: Tx, orgId: string, propertyId: string, day: string, attempt: Attempt) =>
  ({ closed, reasons }: { closed: boolean; reasons: AuditCheck[] }) =>
    tx
      .insert(dayCloseAttempts)
      .values({ orgId, propertyId, day, attemptedBy: attempt.by, closed, reasons });

/**
 * Closes one day once every mandatory check passes: no cash shift open, every guest due out
 * checked out, every guest due in checked in (or marked no-show by the close when the hotel asks
 * it to) and every night stayed charged. The checks that only warn and the differences the
 * reconciliation finds are kept with the close as its exceptions. Each attempt is kept, closed
 * or refused with the checks that failed.
 */
export const closeDay = async (
  tx: Tx,
  orgId: string,
  property: Property,
  day: string,
  rules: Rules,
  attempt: Attempt,
): Promise<CloseOutcome> => {
  const keep = record(tx, orgId, property.id, day, attempt);
  const scope = { propertyId: property.id, timezone: property.timezone, day };
  const checks = await checksOf(tx, { ...scope, autoNoShow: rules.autoNoShow });
  const refused = failing(checks);

  if (refused.length > 0) {
    await keep({ closed: false, reasons: refused });

    return { refused };
  }

  const reconciliation = await reconcile(tx, scope);
  const exceptions = exceptionsOf(checks, reconciliation, rules.cashShifts);
  const unseen = exceptions.filter((exception) => !attempt.acknowledged?.includes(exception.kind));

  if (attempt.acknowledged && unseen.length > 0) {
    throw fail('EXCEPTIONS_NOT_ACKNOWLEDGED', 'Review the exceptions before closing the day', {
      exceptions: unseen.map((exception) => exception.kind),
    });
  }

  if (rules.autoNoShow) await markNoShows(tx, orgId, property, day, rules);

  const [closed] = await tx
    .insert(dayCloses)
    .values({
      orgId,
      propertyId: property.id,
      day,
      closedBy: attempt.by,
      exceptions,
      reconciliation,
      ...(await figuresOf(tx, property, day, rules)),
    })
    .onConflictDoNothing()
    .returning();

  if (!closed) return { already: true };

  await keep({ closed: true, reasons: [] });

  return { closed };
};

/**
 * Closes each open property's days whose closing hour has passed, the ones no member closed by
 * running the night audit first. A day whose mandatory checks fail stays open, with the attempt
 * kept, and so do the days after it. It stops before a day a member reopened: that one waits for
 * a member to close it again.
 */
export const closeDays = (orgId: string, now = new Date()) =>
  withOrg(orgId, async (tx) => {
    const open = await tx
      .select({ id: properties.id, timezone: properties.timezone })
      .from(properties)
      .where(isNull(properties.archivedAt))
      .orderBy(properties.id);

    let closed = 0;

    await inOrder(open, async (property) => {
      await tx
        .select({ id: properties.id })
        .from(properties)
        .where(eq(properties.id, property.id))
        .for('update');
      const rules = await settingsFor(tx, property.id);

      const days = await daysToClose(
        tx,
        property,
        lastClosable(property.timezone, rules.dayClosesAt, now),
      );

      let stopped = false;

      await inOrder(days, async (day) => {
        if (stopped) return;

        const outcome = await closeDay(tx, orgId, property, day, rules, {
          by: null,
          acknowledged: null,
        });

        if ('refused' in outcome) stopped = true;

        if ('closed' in outcome) closed += 1;
      });
    });

    return closed;
  });

/** The latest day a property has closed, or null before its first close. */
export const closedThrough = async (tx: Tx, propertyId: string) => {
  const [latest] = await tx
    .select({ day: max(dayCloses.day) })
    .from(dayCloses)
    .where(and(eq(dayCloses.propertyId, propertyId), isNull(dayCloses.reopenedAt)));

  return latest?.day ?? null;
};

/** Refuses a change to a charge on a day the property has closed: post a correction today. */
export const assertDayOpen = async (tx: Tx, propertyId: string, day: string) => {
  await tx
    .select({ id: properties.id })
    .from(properties)
    .where(eq(properties.id, propertyId))
    .for('share');
  const through = await closedThrough(tx, propertyId);

  if (through && day <= through) {
    throw fail('DAY_CLOSED', `${day} is closed; post the correction on a later day`, {
      closedThrough: through,
    });
  }
};
