import type { PluginMember } from '@erxes/plugin-sdk';
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import type { FOLIO_PAYMENT_METHODS } from '#/db/schema/folios.ts';
import type { MOVEMENT_KINDS } from '#/db/schema/shifts.ts';
import { cashDrawers, drawerMovements, drawerShifts } from '#/db/schema/shifts.ts';
import { addDays, instantIn, partsIn } from '#/lib/dates.ts';
import { fail, found } from '#/lib/errors.ts';
import { settingsFor } from '#/modules/settings/services/settings.ts';

export type DrawerShiftRow = typeof drawerShifts.$inferSelect;

export type ShiftRef = Pick<DrawerShiftRow, 'id'>;

type Method = (typeof FOLIO_PAYMENT_METHODS)[number];

type Period = { name: string; startsAt: string; endsAt: string };

/**
 * The shift time whose local window holds `now`, and the instant it ends. A night shift that
 * ends the next morning holds both the evening and the early hours.
 */
export const periodAt = (periods: Period[], timezone: string, now: Date) => {
  const { day, time } = partsIn(timezone, now);

  const endOf = (period: Period) => {
    if (period.startsAt < period.endsAt) {
      return period.startsAt <= time && time < period.endsAt ? day : null;
    }

    if (time >= period.startsAt) return addDays(day, 1);

    return time < period.endsAt ? day : null;
  };

  for (const period of periods) {
    const endDay = endOf(period);

    if (endDay !== null) {
      return { name: period.name, endsAt: instantIn(timezone, endDay, period.endsAt) };
    }
  }

  return null;
};

/** The shift the member holds, on any property, locked so a close waits for this work. */
const heldBy = async (tx: Tx, member: Pick<PluginMember, 'userId'>) => {
  const [shift] = await tx
    .select()
    .from(drawerShifts)
    .where(and(eq(drawerShifts.holderId, member.userId), isNull(drawerShifts.closedAt)))
    .for('share');

  return shift;
};

/**
 * What each drawer should hold now its shift is closed: the cash the last shift left in it, and
 * the foreign cash beside it.
 */
export const leftInDrawers = async (tx: Tx, drawerIds: string[]) => {
  const rows =
    drawerIds.length === 0
      ? []
      : await tx
          .selectDistinctOn([drawerShifts.drawerId], {
            drawerId: drawerShifts.drawerId,
            left: drawerShifts.leftInDrawer,
            foreign: drawerShifts.foreignCounts,
          })
          .from(drawerShifts)
          .where(and(inArray(drawerShifts.drawerId, drawerIds), isNotNull(drawerShifts.closedAt)))
          .orderBy(drawerShifts.drawerId, desc(drawerShifts.closedAt));

  return (drawerId: string) => {
    const row = rows.find((candidate) => candidate.drawerId === drawerId);

    return {
      cash: row?.left ?? 0,
      foreign: (row?.foreign ?? [])
        .map((count) => ({ currency: count.currency, amount: count.leftInDrawer ?? 0 }))
        .filter((left) => left.amount > 0),
    };
  };
};

/** The open shift `holderId` holds at the property, if any. */
const openShiftAt = async (tx: Tx, holderId: string, propertyId: string) => {
  const [shift] = await tx
    .select({ id: drawerShifts.id })
    .from(drawerShifts)
    .where(
      and(
        eq(drawerShifts.holderId, holderId),
        eq(drawerShifts.propertyId, propertyId),
        isNull(drawerShifts.closedAt),
      ),
    )
    .for('share');

  return shift;
};

/**
 * A gateway payment counts when its money moves: what core newly took lands on the open shift
 * of the member who asked for it, what it handed back on the shift of the member who refunded.
 * With no such shift open, no shift counts it.
 */
export const countGatewayChange = async (
  tx: Tx,
  orgId: string,
  propertyId: string,
  change: { paymentId: string; askedBy: string; refundedBy: string | null; amount: number },
) => {
  if (change.amount === 0) return;

  const holderId = change.amount < 0 ? (change.refundedBy ?? change.askedBy) : change.askedBy;
  const shift = await openShiftAt(tx, holderId, propertyId);

  if (!shift) return;

  await addMovement(tx, { orgId, userId: holderId }, shift, {
    kind: change.amount > 0 ? 'payment' : 'refund',
    method: 'invoice',
    amount: change.amount,
    paymentId: change.paymentId,
  });
};

/**
 * The shift money taken by `member` at the property lands on. None when the property does not
 * use shifts; refused when the member holds no shift, or holds one at another property.
 */
export const requireShift = async (
  tx: Tx,
  member: Pick<PluginMember, 'userId'>,
  propertyId: string,
) => {
  const { cashShifts } = await settingsFor(tx, propertyId);

  if (!cashShifts) return null;

  const shift = await heldBy(tx, member);

  if (!shift) throw fail('NO_SHIFT', 'Open a shift on a cash drawer first');

  if (shift.propertyId !== propertyId) {
    throw fail('SHIFT_ELSEWHERE', 'Your open shift is at another property', {
      propertyId: shift.propertyId,
    });
  }

  return shift;
};

type Actor = Pick<PluginMember, 'orgId' | 'userId'>;

/**
 * Refuses to turn cash shifts off while a shift is open at the property: its holder could no
 * longer close it, so the cash in that drawer would never be counted.
 */
export const refuseOpenShifts = async (tx: Tx, propertyId: string) => {
  const open = await tx
    .select({ drawer: cashDrawers.name })
    .from(drawerShifts)
    .innerJoin(cashDrawers, eq(cashDrawers.id, drawerShifts.drawerId))
    .where(and(eq(drawerShifts.propertyId, propertyId), isNull(drawerShifts.closedAt)))
    .orderBy(asc(cashDrawers.name));

  if (open.length > 0) {
    throw fail('SHIFTS_IN_USE', 'Close the shifts open at this property first', {
      drawers: open.map((row) => row.drawer),
    });
  }
};

export const addMovement = async (
  tx: Tx,
  member: Actor,
  shift: ShiftRef,
  movement: {
    kind: (typeof MOVEMENT_KINDS)[number];
    method: Method;
    /** Foreign cash; the property's currency when left out. */
    currency?: string | null;
    amount: number;
    paymentId?: string;
    note?: string;
  },
) => {
  await tx.insert(drawerMovements).values({
    orgId: member.orgId,
    shiftId: shift.id,
    createdBy: member.userId,
    ...movement,
  });
};

/** What each shift took, per method and currency (null: the property's), net of what went out. */
export const shiftTotals = async (tx: Tx, shiftIds: string[]) => {
  const rows =
    shiftIds.length === 0
      ? []
      : await tx
          .select({
            shiftId: drawerMovements.shiftId,
            method: drawerMovements.method,
            currency: drawerMovements.currency,
            amount: sql<number>`sum(${drawerMovements.amount})::bigint`.mapWith(Number),
          })
          .from(drawerMovements)
          .where(inArray(drawerMovements.shiftId, shiftIds))
          .groupBy(drawerMovements.shiftId, drawerMovements.method, drawerMovements.currency)
          .orderBy(asc(drawerMovements.method), asc(drawerMovements.currency));

  return (shiftId: string) =>
    rows
      .filter((row) => row.shiftId === shiftId)
      .map(({ method, currency, amount }) => ({ method, currency, amount }));
};

export type Totals = { method: Method; currency: string | null; amount: number }[];

/**
 * The property-currency cash the drawer should hold: what the holder counted at the start, and
 * the cash since. Foreign cash is counted apart.
 */
export const expectedCash = (shift: Pick<DrawerShiftRow, 'openingCounted'>, totals: Totals) =>
  shift.openingCounted +
  totals
    .filter((total) => total.method === 'cash' && total.currency === null)
    .reduce((sum, total) => sum + total.amount, 0);

/**
 * The foreign cash the drawer should hold, per currency: what the holder counted at the start,
 * and the cash since. A currency the shift took without counting it at the start starts at none.
 */
export const expectedForeign = (shift: Pick<DrawerShiftRow, 'foreignCounts'>, totals: Totals) => {
  const cash = totals.filter((total) => total.method === 'cash' && total.currency !== null);

  const currencies = new Set([
    ...shift.foreignCounts.map((count) => count.currency),
    ...cash.map((total) => total.currency ?? ''),
  ]);

  return [...currencies].toSorted().map((currency) => ({
    currency,
    amount:
      (shift.foreignCounts.find((count) => count.currency === currency)?.openingCounted ?? 0) +
      cash
        .filter((total) => total.currency === currency)
        .reduce((sum, total) => sum + total.amount, 0),
  }));
};

/** Shifts as members read them: the drawer's name, the takings and whether it ran over. */
export const describeShifts = async (tx: Tx, shifts: DrawerShiftRow[], now = new Date()) => {
  const totalsOf = await shiftTotals(
    tx,
    shifts.map((shift) => shift.id),
  );

  const drawers =
    shifts.length === 0
      ? []
      : await tx
          .select({ id: cashDrawers.id, name: cashDrawers.name })
          .from(cashDrawers)
          .where(
            inArray(
              cashDrawers.id,
              shifts.map((shift) => shift.drawerId),
            ),
          );

  return shifts.map((shift) => {
    const totals = totalsOf(shift.id);

    return {
      ...shift,
      drawerName: drawers.find((drawer) => drawer.id === shift.drawerId)?.name ?? '',
      totals,
      expectedCash: shift.closingExpected ?? expectedCash(shift, totals),
      expectedForeign: shift.closedAt
        ? shift.foreignCounts.map((count) => ({
            currency: count.currency,
            amount: count.closingExpected ?? 0,
          }))
        : expectedForeign(shift, totals),
      overdue: shift.closedAt === null && shift.periodEndsAt !== null && now > shift.periodEndsAt,
    };
  });
};

/** One shift as members read it. */
export const describeShift = async (tx: Tx, shift: DrawerShiftRow) => {
  const [described] = await describeShifts(tx, [shift]);

  return found(described, 'shift');
};

/**
 * Takes a removed payment back off the shift it landed on, or, when that shift has closed, off
 * the shift of the member removing it: a closed count never changes. Each movement it made is
 * reversed in its own currency, so foreign cash goes back in dollars and its change comes back
 * in ours. Money that never landed on a shift, like a matched bank transfer, has nothing to take
 * back.
 */
export const reverseRemoval = async (
  tx: Tx,
  member: PluginMember,
  paymentId: string,
  fallback: ShiftRef | null,
) => {
  const movements = await tx
    .select({
      shiftId: drawerMovements.shiftId,
      method: drawerMovements.method,
      currency: drawerMovements.currency,
      amount: drawerMovements.amount,
    })
    .from(drawerMovements)
    .where(and(eq(drawerMovements.paymentId, paymentId), eq(drawerMovements.kind, 'payment')));

  const [movement] = movements;

  if (!movement) return;

  // Shares the lock a close takes, so the reversal lands before the close counts or after it,
  // never on a shift that has already been counted.
  const [landed] = await tx
    .select({ id: drawerShifts.id })
    .from(drawerShifts)
    .where(and(eq(drawerShifts.id, movement.shiftId), isNull(drawerShifts.closedAt)))
    .for('share');

  const shift = landed ?? fallback;

  if (!shift) return;

  await tx.insert(drawerMovements).values(
    movements.map(({ method, currency, amount }) => ({
      orgId: member.orgId,
      shiftId: shift.id,
      createdBy: member.userId,
      kind: 'removal' as const,
      method,
      currency,
      amount: -amount,
      paymentId,
    })),
  );
};
