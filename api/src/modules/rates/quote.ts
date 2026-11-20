import { and, eq, getTableColumns } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { ratePlans, rates } from '#/db/schema/rates.ts';
import type { PriceSnapshot as Snapshot } from '#/db/schema/reservations.ts';
import { daysBetween, MAX_NIGHTS, nightsOf, weekdayOf } from '#/lib/dates.ts';
import type { RoomTypeRow } from '../inventory/availability.ts';
import { fail, found } from '#/errors.ts';

const { orgId, ...planColumns } = getTableColumns(ratePlans);
const { orgId: _rateOrg, ...rateColumns } = getTableColumns(rates);

export const ratePlanColumns = planColumns;
export const rateRuleColumns = rateColumns;

export type RatePlanRow = Omit<typeof ratePlans.$inferSelect, 'orgId'>;

type RateRow = Omit<typeof rates.$inferSelect, 'orgId'>;

export const PriceSnapshot = z.object({
  ratePlanId: z.string(),
  ratePlanCode: z.string(),
  ratePlanName: z.string(),
  mealPlan: z.string(),
  nights: z.array(z.object({ date: z.string(), rateId: z.string(), price: z.int(), tax: z.int() })),
  roomTotal: z.int(),
  discount: z.int(),
  taxPercent: z.number(),
  taxIncluded: z.boolean(),
  tax: z.int(),
  total: z.int(),
  quotedAt: z.string(),
});

export const loadRatePlan = async (tx: Tx, id: string) =>
  found((await tx.select(planColumns).from(ratePlans).where(eq(ratePlans.id, id)))[0], 'rate_plan');

export const taxOn = (amount: number, percent: number, included: boolean) =>
  included
    ? Math.round((amount * percent) / (100 + percent))
    : Math.round((amount * percent) / 100);

const covers = (rate: RateRow, night: string) =>
  (rate.dateFrom === null || rate.dateFrom <= night) &&
  (rate.dateTo === null || night <= rate.dateTo) &&
  (rate.daysOfWeek === null || rate.daysOfWeek.includes(weekdayOf(night)));

const spanOf = (rate: RateRow) =>
  rate.dateFrom && rate.dateTo ? daysBetween(rate.dateFrom, rate.dateTo) : 100_000;

const rankOf = (rate: RateRow) => [
  rate.dateFrom || rate.dateTo ? 1 : 0,
  rate.daysOfWeek ? 1 : 0,
  -spanOf(rate),
  rate.createdAt.getTime(),
];

const outranks = (a: RateRow, b: RateRow) => {
  const [left, right] = [rankOf(a), rankOf(b)];
  const index = left.findIndex((value, at) => value !== right[at]);

  return index >= 0 && (left[index] ?? 0) > (right[index] ?? 0);
};

const rateFor = (rules: RateRow[], night: string) =>
  rules
    .filter((rate) => covers(rate, night))
    .reduce<RateRow | undefined>(
      (best, rate) => (best === undefined || outranks(rate, best) ? rate : best),
      undefined,
    );

interface Party {
  adults: number;
  children: number;
}

const assertFits = (type: RoomTypeRow, party: Party) => {
  if (
    party.adults > type.maxAdults ||
    party.children > type.maxChildren ||
    party.adults + party.children > type.maxOccupancy
  ) {
    throw fail(
      'OCCUPANCY',
      `${type.name} takes up to ${type.maxAdults} adults and ${type.maxChildren} children, ${type.maxOccupancy} in all`,
      { maxAdults: type.maxAdults, maxChildren: type.maxChildren, maxOccupancy: type.maxOccupancy },
    );
  }
};

const nightPrice = (rate: RateRow, type: RoomTypeRow, party: Party, adjustPercent: number) => {
  const extraAdults = Math.max(party.adults - type.baseOccupancy, 0);

  const extraChildren = Math.max(
    party.adults + party.children - type.baseOccupancy - extraAdults,
    0,
  );

  const price = rate.amount + extraAdults * rate.extraAdult + extraChildren * rate.extraChild;

  return Math.max(Math.round(price * (1 + adjustPercent / 100)), 0);
};

const totalled = (price: Omit<Snapshot, 'roomTotal' | 'tax' | 'total' | 'quotedAt'>): Snapshot => {
  const roomTotal = price.nights.reduce((sum, night) => sum + night.price, 0);
  const discount = Math.min(price.discount, roomTotal);

  const tax =
    price.nights.reduce((sum, night) => sum + night.tax, 0) -
    taxOn(discount, price.taxPercent, price.taxIncluded);

  const net = roomTotal - discount;

  return {
    ...price,
    roomTotal,
    discount,
    tax,
    total: price.taxIncluded ? net : net + tax,
    quotedAt: new Date().toISOString(),
  };
};

/**
 * The price of a stay cut short at `checkOut`. The discount shrinks with the room total, so a
 * guest who leaves early keeps the same share off, not the whole amount.
 */
export const shortened = (price: Snapshot, checkOut: string, checkIn = '') => {
  const nights = price.nights.filter((night) => night.date >= checkIn && night.date < checkOut);
  const kept = nights.reduce((sum, night) => sum + night.price, 0);

  const discount = price.roomTotal > 0 ? Math.round((price.discount * kept) / price.roomTotal) : 0;

  return totalled({ ...price, nights, discount });
};

export interface QuoteRequest extends Party {
  plan: RatePlanRow;
  roomType: RoomTypeRow;
  checkIn: string;
  checkOut: string;
  discount: number;
  taxPercent: number;
  taxIncluded: boolean;
  keep?: Snapshot | null;
}

const assertLength = (plan: RatePlanRow, nights: number) => {
  if (nights < 1) throw fail('CHECK_OUT_BEFORE_CHECK_IN', 'Check-out must be after check-in');

  if (nights > MAX_NIGHTS)
    throw fail('TOO_MANY_DAYS', `A stay is at most ${MAX_NIGHTS} nights`, { max: MAX_NIGHTS });

  if (nights < plan.minStay) {
    throw fail('STAY_LENGTH', `${plan.name} needs at least ${plan.minStay} nights`, {
      minStay: plan.minStay,
    });
  }

  if (plan.maxStay !== null && nights > plan.maxStay) {
    throw fail('STAY_LENGTH', `${plan.name} allows at most ${plan.maxStay} nights`, {
      maxStay: plan.maxStay,
    });
  }
};

export const quote = async (tx: Tx, request: QuoteRequest): Promise<Snapshot> => {
  const { plan, roomType, taxPercent, taxIncluded } = request;
  const dates = nightsOf(request.checkIn, request.checkOut);

  assertLength(plan, dates.length);
  assertFits(roomType, request);

  const rules = await tx
    .select(rateColumns)
    .from(rates)
    .where(and(eq(rates.ratePlanId, plan.parentId ?? plan.id), eq(rates.roomTypeId, roomType.id)));

  const adjust = plan.parentId ? plan.adjustPercent : 0;
  const kept = new Map((request.keep?.nights ?? []).map((night) => [night.date, night]));

  const nights = dates.map((date) => {
    const before = kept.get(date);

    if (before) return before;

    const rate = rateFor(rules, date);

    if (!rate) {
      throw fail('NO_RATE', `${plan.name} has no price for ${roomType.name} on ${date}`, { date });
    }

    const price = nightPrice(rate, roomType, request, adjust);

    return { date, rateId: rate.id, price, tax: taxOn(price, taxPercent, taxIncluded) };
  });

  if (request.discount > nights.reduce((sum, night) => sum + night.price, 0)) {
    throw fail('DISCOUNT_TOO_BIG', 'The discount is more than the room total');
  }

  return totalled({
    ratePlanId: plan.id,
    ratePlanCode: plan.code,
    ratePlanName: plan.name,
    mealPlan: plan.mealPlan,
    nights,
    discount: request.discount,
    taxPercent,
    taxIncluded,
  });
};
