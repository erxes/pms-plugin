import { and, eq, getTableColumns } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { ratePlans, rates } from '#/db/schema/rates.ts';
import type { PriceSnapshot as Snapshot } from '#/db/schema/reservations.ts';
import { daysBetween, MAX_NIGHTS, nightsOf, weekdayOf } from '#/lib/dates.ts';
import type { RoomTypeRow } from '#/modules/inventory/availability.ts';
import { fail, found } from '#/lib/errors.ts';
import { assertOpen } from '#/modules/rates/services/restrictions.ts';
import { taxOn, totalled } from '#/modules/rates/utils/pricing.ts';
import { type Booker, loadRoomPricing, roomPriceFor, type RoomPricing } from './roomPricing.ts';

const { orgId, ...planColumns } = getTableColumns(ratePlans);
const { orgId: _rateOrg, ...rateColumns } = getTableColumns(rates);

export const ratePlanColumns = planColumns;
export const rateRuleColumns = rateColumns;

export type RatePlanRow = Omit<typeof ratePlans.$inferSelect, 'orgId'>;

export type RateRow = Omit<typeof rates.$inferSelect, 'orgId'>;

/** A plan priced off a parent uses the parent's rates, adjusted by its own percent. */
export const pricedBy = (plan: RatePlanRow) => ({
  ratePlanId: plan.parentId ?? plan.id,
  adjustPercent: plan.parentId ? plan.adjustPercent : 0,
});

export const loadRatePlan = async (tx: Tx, id: string) =>
  found((await tx.select(planColumns).from(ratePlans).where(eq(ratePlans.id, id)))[0], 'rate_plan');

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

export const rateFor = (rules: RateRow[], night: string) =>
  rules
    .filter((rate) => covers(rate, night))
    .reduce<RateRow | undefined>(
      (best, rate) => (best === undefined || outranks(rate, best) ? rate : best),
      undefined,
    );

export interface Party {
  adults: number;
  children: number;
}

export const fits = (type: RoomTypeRow, party: Party) =>
  party.adults <= type.maxAdults &&
  party.children <= type.maxChildren &&
  party.adults + party.children <= type.maxOccupancy;

const PLURALS = { adult: 'adults', child: 'children', guest: 'guests' } as const;

const counted = (count: number, one: keyof typeof PLURALS) =>
  `${count} ${count === 1 ? one : PLURALS[one]}`;

const partyOf = ({ adults, children }: Party) =>
  children
    ? `${counted(adults, 'adult')} and ${counted(children, 'child')}`
    : counted(adults, 'adult');

const assertFits = (type: RoomTypeRow, party: Party) => {
  if (!fits(type, party)) {
    throw fail(
      'OCCUPANCY',
      `${type.name} takes at most ${counted(type.maxAdults, 'adult')}, ${counted(type.maxChildren, 'child')} and ${counted(type.maxOccupancy, 'guest')} in all: too small for ${partyOf(party)}`,
      { maxAdults: type.maxAdults, maxChildren: type.maxChildren, maxOccupancy: type.maxOccupancy },
    );
  }
};

export const nightPrice = (
  rate: RateRow,
  type: RoomTypeRow,
  party: Party,
  adjustPercent: number,
) => {
  const extraAdults = Math.max(party.adults - type.baseOccupancy, 0);

  const extraChildren = Math.max(
    party.adults + party.children - type.baseOccupancy - extraAdults,
    0,
  );

  const price = rate.amount + extraAdults * rate.extraAdult + extraChildren * rate.extraChild;

  return Math.max(Math.round(price * (1 + adjustPercent / 100)), 0);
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
  pricing?: RoomPricing;
  booker?: Booker;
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

/** Validate the stay and find its nightly tariffs before any automatic discount. */
export const baseNights = async (tx: Tx, request: QuoteRequest) => {
  const { plan, roomType } = request;
  const dates = nightsOf(request.checkIn, request.checkOut);

  assertLength(plan, dates.length);
  assertFits(roomType, request);

  // A sale keeps to the restrictions; a kept price (a stay already sold) does not.
  if (!request.keep) {
    await assertOpen(tx, {
      propertyId: plan.propertyId,
      ratePlanId: plan.id,
      parentId: plan.parentId,
      roomTypeId: roomType.id,
      checkIn: request.checkIn,
      checkOut: request.checkOut,
      dates,
    });
  }

  const { ratePlanId, adjustPercent } = pricedBy(plan);

  const rules = await tx
    .select(rateColumns)
    .from(rates)
    .where(and(eq(rates.ratePlanId, ratePlanId), eq(rates.roomTypeId, roomType.id)));

  const kept = new Map((request.keep?.nights ?? []).map((night) => [night.date, night]));

  return dates.map((date) => {
    const before = kept.get(date);

    if (before)
      return { date, rateId: before.rateId, basePrice: before.basePrice ?? before.price, before };

    const rate = rateFor(rules, date);

    if (!rate) {
      throw fail('NO_RATE', `${plan.name} has no price for ${roomType.name} on ${date}`, { date });
    }

    return {
      date,
      rateId: rate.id,
      basePrice: nightPrice(rate, roomType, request, adjustPercent),
      before,
    };
  });
};

export const quote = async (tx: Tx, request: QuoteRequest): Promise<Snapshot> => {
  const { plan, roomType, taxPercent, taxIncluded } = request;
  const base = await baseNights(tx, request);

  const pricing =
    request.pricing ?? (await loadRoomPricing(tx, roomType.propertyId, request.booker));

  const subtotal = base.reduce((sum, night) => sum + night.basePrice, 0);

  const nights = base.map(({ date, rateId, basePrice, before }) => {
    if (before) return before;

    const price = roomPriceFor(
      pricing,
      roomType.productId,
      basePrice,
      base.length,
      subtotal,
      request.checkIn,
    );

    return {
      date,
      rateId,
      price,
      tax: taxOn(price, taxPercent, taxIncluded),
      ...(basePrice === price ? {} : { basePrice }),
    };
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
