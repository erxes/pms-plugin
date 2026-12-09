import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { roomTypes } from '#/db/schema/property.ts';
import { ratePlans, rates } from '#/db/schema/rates.ts';
import { addDays, nightsOf } from '#/lib/dates.ts';
import { sellableRoomsOf } from '#/modules/channels/services/listing.ts';
import {
  type RatePlanRow,
  type RateRow,
  pricedBy,
  rateFor,
  ratePlanColumns,
  rateRuleColumns,
} from '#/modules/rates/services/quote.ts';

/** How far ahead a price counts: one starting later than this reads as missing. */
const READY_DAYS = 30;

/**
 * A room type's price for booking: `ready` sells tonight, `later` starts on `from`, `inactive`
 * sits in a draft or inactive plan, `missing` is in no plan.
 */
const PRICE_STATES = ['ready', 'later', 'inactive', 'missing'] as const;

const RoomTypeReadiness = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  rooms: z.int(),
  price: z.enum(PRICE_STATES),
  /** The first priced night, when the price starts later. */
  from: z.string().nullable(),
  /** The plan that prices it, or the one to price it in. */
  ratePlanId: z.string().nullable(),
});

export const Readiness = z.object({
  /** Some room type has a room to sell and a price tonight. */
  ready: z.boolean(),
  ratePlans: z.int(),
  roomTypes: z.array(RoomTypeReadiness),
});

type Price = Pick<z.infer<typeof RoomTypeReadiness>, 'price' | 'from' | 'ratePlanId'>;

/** The first night in `nights` a plan prices the room type, with the plan. */
const firstPriced = (
  plans: RatePlanRow[],
  rules: RateRow[],
  roomTypeId: string,
  nights: string[],
) => {
  const priced = plans.map((plan) => {
    const { ratePlanId } = pricedBy(plan);

    return {
      plan,
      own: rules.filter((rule) => rule.ratePlanId === ratePlanId && rule.roomTypeId === roomTypeId),
    };
  });

  for (const night of nights) {
    const found = priced.find(({ own }) => rateFor(own, night));

    if (found) return { night, plan: found.plan };
  }

  return undefined;
};

const priceOf = (
  plans: RatePlanRow[],
  rules: RateRow[],
  roomTypeId: string,
  nights: string[],
): Price => {
  const active = plans.filter((plan) => plan.status === 'active');
  const selling = firstPriced(active, rules, roomTypeId, nights);

  if (selling) {
    return {
      price: selling.night === nights[0] ? 'ready' : 'later',
      from: selling.night === nights[0] ? null : selling.night,
      ratePlanId: selling.plan.id,
    };
  }

  const idle = firstPriced(
    plans.filter((plan) => plan.status !== 'active'),
    rules,
    roomTypeId,
    nights,
  );

  return {
    price: idle ? 'inactive' : 'missing',
    from: null,
    ratePlanId: idle?.plan.id ?? active[0]?.id ?? plans[0]?.id ?? null,
  };
};

/** What each active room type lacks before it can be booked from `today`. */
export const readinessOf = async (tx: Tx, propertyId: string, today: string) => {
  const types = await tx
    .select({ id: roomTypes.id, code: roomTypes.code, name: roomTypes.name })
    .from(roomTypes)
    .where(and(eq(roomTypes.propertyId, propertyId), eq(roomTypes.status, 'active')))
    .orderBy(asc(roomTypes.code));

  const plans = await tx
    .select(ratePlanColumns)
    .from(ratePlans)
    .where(eq(ratePlans.propertyId, propertyId))
    .orderBy(asc(ratePlans.code));

  const sources = [...new Set(plans.map((plan) => pricedBy(plan).ratePlanId))];

  const rules = sources.length
    ? await tx.select(rateRuleColumns).from(rates).where(inArray(rates.ratePlanId, sources))
    : [];

  const sellable = await sellableRoomsOf(tx, propertyId);
  const nights = nightsOf(today, addDays(today, READY_DAYS));

  const checked = types.map((type) => ({
    ...type,
    rooms: sellable.get(type.id) ?? 0,
    ...priceOf(plans, rules, type.id, nights),
  }));

  return {
    ready: checked.some((type) => type.rooms > 0 && type.price === 'ready'),
    ratePlans: plans.length,
    roomTypes: checked,
  };
};
