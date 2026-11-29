import { and, eq, getTableColumns, gte, lte } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { rateRestrictions } from '#/db/schema/rates.ts';
import { weekdayOf } from '#/lib/dates.ts';
import { fail } from '#/lib/errors.ts';

const { orgId: _restrictionOrg, ...columns } = getTableColumns(rateRestrictions);

export const restrictionColumns = columns;

export type RestrictionRow = Omit<typeof rateRestrictions.$inferSelect, 'orgId'>;

/** What one night allows a rate of a room type: the strictest of the rows that cover it. */
export interface NightRule {
  stopSell: boolean;
  closedToArrival: boolean;
  closedToDeparture: boolean;
  minStay: number | null;
  maxStay: number | null;
}

export interface Cell {
  ratePlanId: string;
  /** The plan it derives from: a restriction on that plan binds it too. */
  parentId: string | null;
  roomTypeId: string;
  night: string;
}

const OPEN: NightRule = {
  stopSell: false,
  closedToArrival: false,
  closedToDeparture: false,
  minStay: null,
  maxStay: null,
};

/**
 * The restrictions of a property that touch `from`..`to` (both inclusive). The desk and the
 * website keep to the `everywhere` rows; channel managers also get the `channels` ones.
 */
export const loadRestrictions = (
  tx: Tx,
  {
    propertyId,
    from,
    to,
    channels,
  }: { propertyId: string; from: string; to: string; channels: boolean },
) =>
  tx
    .select(columns)
    .from(rateRestrictions)
    .where(
      and(
        eq(rateRestrictions.propertyId, propertyId),
        lte(rateRestrictions.dateFrom, to),
        gte(rateRestrictions.dateTo, from),
        channels ? undefined : eq(rateRestrictions.appliesTo, 'everywhere'),
      ),
    );

const covers = (row: RestrictionRow, { ratePlanId, parentId, roomTypeId, night }: Cell) =>
  (row.ratePlanId === null || row.ratePlanId === ratePlanId || row.ratePlanId === parentId) &&
  (row.roomTypeId === null || row.roomTypeId === roomTypeId) &&
  row.dateFrom <= night &&
  night <= row.dateTo &&
  (row.daysOfWeek === null || row.daysOfWeek.includes(weekdayOf(night)));

const stricter = (a: number | null, b: number | null, pick: (a: number, b: number) => number) =>
  a === null ? b : b === null ? a : pick(a, b);

export const ruleOf = (rows: RestrictionRow[], cell: Cell): NightRule =>
  rows
    .filter((row) => covers(row, cell))
    .reduce<NightRule>(
      (rule, row) => ({
        stopSell: rule.stopSell || row.stopSell,
        closedToArrival: rule.closedToArrival || row.closedToArrival,
        closedToDeparture: rule.closedToDeparture || row.closedToDeparture,
        minStay: stricter(rule.minStay, row.minStay, Math.max),
        maxStay: stricter(rule.maxStay, row.maxStay, Math.min),
      }),
      OPEN,
    );

interface Stay {
  propertyId: string;
  ratePlanId: string;
  parentId: string | null;
  roomTypeId: string;
  checkIn: string;
  checkOut: string;
  dates: string[];
}

/**
 * Refuses a stay the `everywhere` restrictions close: a stop-sell night, an arrival or departure
 * day that is closed, or a length the arrival day doesn't allow.
 */
export const assertOpen = async (tx: Tx, stay: Stay) => {
  const rows = await loadRestrictions(tx, {
    propertyId: stay.propertyId,
    from: stay.checkIn,
    to: stay.checkOut,
    channels: false,
  });

  if (rows.length === 0) return;

  const on = (night: string) => ruleOf(rows, { ...stay, night });
  const stopped = stay.dates.find((night) => on(night).stopSell);

  if (stopped) {
    throw fail('CLOSED', `This rate is not sold on ${stopped}`, {
      field: 'stopSell',
      date: stopped,
    });
  }

  const arrival = on(stay.checkIn);

  if (arrival.closedToArrival) {
    throw fail('CLOSED', `This rate takes no arrivals on ${stay.checkIn}`, {
      field: 'closedToArrival',
      date: stay.checkIn,
    });
  }

  if (on(stay.checkOut).closedToDeparture) {
    throw fail('CLOSED', `This rate takes no departures on ${stay.checkOut}`, {
      field: 'closedToDeparture',
      date: stay.checkOut,
    });
  }

  const nights = stay.dates.length;

  if (arrival.minStay !== null && nights < arrival.minStay) {
    throw fail(
      'STAY_LENGTH',
      `Stays arriving on ${stay.checkIn} need at least ${arrival.minStay} nights`,
      {
        minStay: arrival.minStay,
      },
    );
  }

  if (arrival.maxStay !== null && nights > arrival.maxStay) {
    throw fail(
      'STAY_LENGTH',
      `Stays arriving on ${stay.checkIn} can run at most ${arrival.maxStay} nights`,
      {
        maxStay: arrival.maxStay,
      },
    );
  }
};
