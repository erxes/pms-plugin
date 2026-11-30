import { and, inArray } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { rates } from '#/db/schema/rates.ts';
import { addDays, nightsOf } from '#/lib/dates.ts';
import type { RoomTypeRow } from '#/modules/inventory/availability.ts';
import { nightsOfProperty } from '#/modules/inventory/queries/availability.ts';
import { loadRoomPricing, roomPriceFor } from './roomPricing.ts';
import {
  fits,
  nightPrice,
  type Party,
  pricedBy,
  rateFor,
  rateRuleColumns,
  type RatePlanRow,
} from './quote.ts';

/** How many nights ahead a "from" price looks, starting today. */
export const FROM_PRICE_NIGHTS = 60;

/** The fewest guests a website books, so no extra-guest charge is added. */
const ONE_ADULT: Party = { adults: 1, children: 0 };

interface FromPriceQuery {
  propertyId: string;
  /** Today in the property's time zone. */
  today: string;
  types: RoomTypeRow[];
  plans: RatePlanRow[];
}

/**
 * The lowest price each room type's night is quoted at, for one adult, over the next 60 nights
 * from `today`, across `plans`, on nights it has a room free. It is a night's price as an
 * availability offer's `nights` show it, before tax unless tax is included. A plan's stay-length
 * limits are left out: they refuse stays, not one night's price. null: no such night has a rate.
 */
export const fromPrices = async (tx: Tx, query: FromPriceQuery) => {
  const prices = new Map<string, number | null>(query.types.map((type) => [type.id, null]));

  if (!query.types.length || !query.plans.length) return prices;

  const to = addDays(query.today, FROM_PRICE_NIGHTS);
  const typeIds = query.types.map((type) => type.id);

  const free = await nightsOfProperty(tx, {
    propertyId: query.propertyId,
    from: query.today,
    to,
    roomTypeIds: typeIds,
  });

  const open = new Set(
    free
      .filter((night) => night.available > 0)
      .map((night) => `${night.roomTypeId}:${night.night}`),
  );

  const rules = await tx
    .select(rateRuleColumns)
    .from(rates)
    .where(
      and(
        inArray(rates.ratePlanId, [
          ...new Set(query.plans.map((plan) => pricedBy(plan).ratePlanId)),
        ]),
        inArray(rates.roomTypeId, typeIds),
      ),
    );

  const nights = nightsOf(query.today, to);
  const pricing = await loadRoomPricing(tx, query.propertyId);

  for (const type of query.types.filter((candidate) => fits(candidate, ONE_ADULT))) {
    const openNights = nights.filter((night) => open.has(`${type.id}:${night}`));

    for (const plan of query.plans) {
      const { ratePlanId, adjustPercent } = pricedBy(plan);

      const own = rules.filter(
        (rate) => rate.ratePlanId === ratePlanId && rate.roomTypeId === type.id,
      );

      for (const night of openNights) {
        const rate = rateFor(own, night);
        const lowest = prices.get(type.id) ?? null;

        if (rate) {
          const base = nightPrice(rate, type, ONE_ADULT, adjustPercent);
          const price = roomPriceFor(pricing, type.productId, base, 1, base, night);

          prices.set(type.id, lowest === null ? price : Math.min(lowest, price));
        }
      }
    }
  }

  return prices;
};
