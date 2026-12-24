import type { PluginMember } from '@erxes/plugin-sdk';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { approvals } from '#/db/schema/approvals.ts';
import type { Tx } from '#/db/client.ts';
import { dayCloseAttempts, dayCloses, type EXCEPTION_KINDS } from '#/db/schema/dayCloses.ts';
import { addDays, daysBetween, todayIn } from '#/lib/dates.ts';
import { fail, found } from '#/lib/errors.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { ratesOf } from '#/modules/reports/queries/daily.ts';
import { settingsFor } from '#/modules/settings/services/settings.ts';
import { checkItemsOf, type CheckKind, checksOf, missingNights } from './checks.ts';
import { closeDay, closedThrough, figuresOf, lastClosable, reopenedAfter } from './close.ts';
import { exceptionsOf, reconcile } from './reconcile.ts';

type ExceptionKind = (typeof EXCEPTION_KINDS)[number];

const windowFor = async (tx: Tx, propertyId: string, timezone: string, closesAt: string) => {
  const through = await closedThrough(tx, propertyId);
  const now = new Date();
  const last = lastClosable(timezone, closesAt, now);

  const next = through
    ? addDays(through, 1)
    : ((await reopenedAfter(tx, propertyId, null)) ?? last);

  return {
    closedThrough: through,
    lastClosable: last,
    nextDay: next,
    today: todayIn(timezone, now),
  };
};

const liveClose = async (tx: Tx, propertyId: string, day: string) => {
  const [close] = await tx
    .select()
    .from(dayCloses)
    .where(
      and(
        eq(dayCloses.propertyId, propertyId),
        eq(dayCloses.day, day),
        isNull(dayCloses.reopenedAt),
      ),
    );

  return close;
};

/** The latest attempts at closing a day, kept to show who tried, when and why it failed. */
const MOST_ATTEMPTS = 10;

const attemptsOn = (tx: Tx, propertyId: string, day: string) =>
  tx
    .select({
      id: dayCloseAttempts.id,
      attemptedBy: dayCloseAttempts.attemptedBy,
      closed: dayCloseAttempts.closed,
      reasons: dayCloseAttempts.reasons,
      createdAt: dayCloseAttempts.createdAt,
    })
    .from(dayCloseAttempts)
    .where(and(eq(dayCloseAttempts.propertyId, propertyId), eq(dayCloseAttempts.day, day)))
    .orderBy(desc(dayCloseAttempts.createdAt), desc(dayCloseAttempts.id))
    .limit(MOST_ATTEMPTS);

/** The reopen of a close another member has still to approve. */
const reopenAsked = async (tx: Tx, closeId: string) => {
  const [asked] = await tx
    .select({
      id: approvals.id,
      requestedBy: approvals.requestedBy,
      reason: approvals.reason,
      createdAt: approvals.createdAt,
    })
    .from(approvals)
    .where(
      and(
        eq(approvals.kind, 'day_reopen'),
        eq(approvals.recordId, closeId),
        inArray(approvals.status, ['pending', 'processing']),
      ),
    )
    .limit(1);

  return asked ?? null;
};

/** What a property's checks look at on one of its days. */
const scopeOf = async (tx: Tx, propertyId: string, day: string) => {
  const property = await loadProperty(tx, propertyId);
  const rules = await settingsFor(tx, property.id);

  return {
    propertyId: property.id,
    timezone: property.timezone,
    day,
    autoNoShow: rules.autoNoShow,
  };
};

/** A page of one check's records on a property's day, from `cursor`. */
export const checkPage = async (
  tx: Tx,
  {
    propertyId,
    day,
    kind,
    cursor,
  }: { propertyId: string; day: string; kind: CheckKind; cursor?: string },
) => checkItemsOf(tx, await scopeOf(tx, propertyId, day), kind, cursor);

/** The reservations that stayed a property's night with no room charge posted. */
export const unpostedNights = async (tx: Tx, propertyId: string, day: string) =>
  missingNights(tx, await scopeOf(tx, propertyId, day));

/**
 * A day as the night audit sees it: whether it is closed or locked by a later close, its figures and reconciliation (as kept
 * at the close, or as they stand while it is open), what still stands open at its end, the
 * exceptions a close keeps, and every attempt at closing it. `behind` counts the ended days still
 * open, the business date's lag.
 */
export const auditOf = async (tx: Tx, propertyId: string, asked?: string) => {
  const property = await loadProperty(tx, propertyId);
  const rules = await settingsFor(tx, property.id);
  const window = await windowFor(tx, property.id, property.timezone, rules.dayClosesAt);

  const day =
    asked ??
    (window.nextDay <= window.lastClosable
      ? window.nextDay
      : (window.closedThrough ?? window.lastClosable));

  const scope = { propertyId: property.id, timezone: property.timezone, day };
  const close = await liveClose(tx, property.id, day);

  const locked =
    close !== undefined || (window.closedThrough !== null && day <= window.closedThrough);

  // A locked day takes no close: what still stands open shows on the next day to close.
  const checks = locked ? [] : await checksOf(tx, { ...scope, autoNoShow: rules.autoNoShow });
  const reconciliation = close?.reconciliation ?? (await reconcile(tx, scope));
  const figures = close ?? (await figuresOf(tx, property, day, rules));
  const { restaurant } = reconciliation;

  return {
    currency: property.currency,
    day,
    ...window,
    behind:
      window.nextDay <= window.lastClosable
        ? daysBetween(window.nextDay, window.lastClosable) + 1
        : 0,
    dayClosesAt: rules.dayClosesAt,
    autoNoShow: rules.autoNoShow,
    close: close ?? null,
    locked,
    figures: {
      ...figures,
      ...ratesOf({
        available: figures.rooms,
        sold: figures.sold,
        overstays: figures.overstays,
        roomRevenue: figures.roomRevenue,
      }),
      restaurant: restaurant.toRooms + restaurant.billed,
    },
    checks,
    reconciliation,
    exceptions:
      close?.exceptions ?? (locked ? [] : exceptionsOf(checks, reconciliation, rules.cashShifts)),
    attempts: await attemptsOn(tx, property.id, day),
    reopenAsked: close ? await reopenAsked(tx, close.id) : null,
  };
};

/**
 * Runs the night audit for the day after the last closed one, once it has ended. It closes only
 * when every mandatory check passes and the member has seen each exception; the member is kept
 * as the one who closed it. A refused attempt is kept too, so the caller commits before failing.
 */
export const closeByHand = async (
  tx: Tx,
  member: PluginMember,
  {
    propertyId,
    day,
    acknowledged,
  }: { propertyId: string; day: string; acknowledged: ExceptionKind[] },
) => {
  const property = await loadProperty(tx, propertyId, 'update');
  const rules = await settingsFor(tx, property.id);

  const {
    closedThrough: through,
    nextDay: next,
    lastClosable: last,
  } = await windowFor(tx, propertyId, property.timezone, rules.dayClosesAt);

  if (day !== next || day > last) {
    throw fail('DAY_CLOSED', `Only ${next} can be closed, once it has ended`, {
      closedThrough: through,
    });
  }

  const outcome = await closeDay(tx, member.orgId, property, day, rules, {
    by: member.userId,
    acknowledged,
  });

  if ('already' in outcome) {
    throw fail('DAY_CLOSED', `${day} is closed already`, { closedThrough: day });
  }

  return outcome;
};

/**
 * The close a reopen asks for, with its property locked: it must be the property's latest closed
 * day, or the reopen is `DAY_CLOSED`.
 */
export const latestClose = async (tx: Tx, closeId: string) => {
  const close = found(
    (await tx.select().from(dayCloses).where(eq(dayCloses.id, closeId)))[0],
    'day_close',
  );

  await loadProperty(tx, close.propertyId, 'update');
  const through = await closedThrough(tx, close.propertyId);

  if (close.reopenedAt || close.day !== through) {
    throw fail('DAY_CLOSED', `Only the latest closed day, ${through}, can be reopened`, {
      closedThrough: through,
    });
  }

  return close;
};

/**
 * Reopens the latest closed day so its charges can change again, once a member other than the one
 * who asked approved it. The hourly close leaves it open: a member closes it again by running the
 * night audit.
 */
export const reopenDay = async (
  tx: Tx,
  approver: PluginMember,
  { closeId, reason, requestedBy }: { closeId: string; reason: string; requestedBy: string },
) => {
  const close = await latestClose(tx, closeId);

  const [reopened] = await tx
    .update(dayCloses)
    .set({
      reopenedAt: new Date(),
      reopenedBy: requestedBy,
      reopenApprovedBy: approver.userId,
      reopenReason: reason,
    })
    .where(and(eq(dayCloses.id, close.id), isNull(dayCloses.reopenedAt)))
    .returning();

  return found(reopened, 'day_close');
};
