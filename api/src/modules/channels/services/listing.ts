import { and, asc, count, eq, inArray } from 'drizzle-orm';
import { type Tx, withOrg } from '#/db/client.ts';
import { rooms, roomTypes } from '#/db/schema/property.ts';
import { ratePlans, rates } from '#/db/schema/rates.ts';
import { addDays, nightsOf } from '#/lib/dates.ts';
import { type RoomTypeRow, roomTypeColumns } from '#/modules/inventory/availability.ts';
import {
  type PropertyRow,
  loadProperty,
  rulesFor,
} from '#/modules/properties/procedures/properties.ts';
import {
  type RatePlanRow,
  type RateRow,
  pricedBy,
  rateFor,
  ratePlanColumns,
  rateRuleColumns,
} from '#/modules/rates/services/quote.ts';
import { photoIdsOf } from '#/modules/website/services/photos.ts';

/** How far ahead an OTA wants a price on every night. */
const PRICED_DAYS = 365;

interface Gap {
  ratePlanId: string;
  roomTypeId: string;
  nights: number;
  from: string;
}

export interface Listing {
  property: PropertyRow & { checkInTime: string; checkOutTime: string };
  /** The active room types, with their sellable rooms and photos. */
  roomTypes: (RoomTypeRow & { rooms: number; photoIds: string[] })[];
  /** The active rate plans, with the cancellation terms in force and the room types they price. */
  ratePlans: (RatePlanRow & { roomTypeIds: string[] })[];
  /** The nights of the coming year a plan leaves unpriced for a room type it prices. */
  gaps: Gap[];
}

/** Each room type's sellable rooms; an archived room is never sellable. */
export const sellableRoomsOf = async (tx: Tx, propertyId: string) => {
  const counted = await tx
    .select({ roomTypeId: rooms.roomTypeId, rooms: count() })
    .from(rooms)
    .where(and(eq(rooms.propertyId, propertyId), eq(rooms.sellable, true)))
    .groupBy(rooms.roomTypeId);

  return new Map(counted.map((row) => [row.roomTypeId, row.rooms]));
};

/** Each plan's priced room types, and the nights each leaves without a price. */
const pricesOf = (plans: RatePlanRow[], types: RoomTypeRow[], rules: RateRow[], nights: string[]) =>
  plans.map((plan) => {
    const { ratePlanId } = pricedBy(plan);

    const priced = types.flatMap((type) => {
      const own = rules.filter(
        (rule) => rule.ratePlanId === ratePlanId && rule.roomTypeId === type.id,
      );

      return own.length
        ? [{ roomTypeId: type.id, unpriced: nights.filter((night) => !rateFor(own, night)) }]
        : [];
    });

    return {
      plan,
      roomTypeIds: priced.map((pair) => pair.roomTypeId),
      gaps: priced.flatMap(({ roomTypeId, unpriced: [from, ...rest] }) =>
        from ? [{ ratePlanId: plan.id, roomTypeId, nights: rest.length + 1, from }] : [],
      ),
    };
  });

const loadListing = async (tx: Tx, owner: { orgId: string }, propertyId: string) => {
  const property = await loadProperty(tx, propertyId);
  const rules = await rulesFor(tx, property);

  const types = await tx
    .select(roomTypeColumns)
    .from(roomTypes)
    .where(and(eq(roomTypes.propertyId, propertyId), eq(roomTypes.status, 'active')))
    .orderBy(asc(roomTypes.code));

  const plans = await tx
    .select(ratePlanColumns)
    .from(ratePlans)
    .where(and(eq(ratePlans.propertyId, propertyId), eq(ratePlans.status, 'active')))
    .orderBy(asc(ratePlans.code));

  const sources = [...new Set(plans.map((plan) => pricedBy(plan).ratePlanId))];

  const rateRules = sources.length
    ? await tx.select(rateRuleColumns).from(rates).where(inArray(rates.ratePlanId, sources))
    : [];

  return {
    property: { ...property, checkInTime: rules.checkInTime, checkOutTime: rules.checkOutTime },
    terms: rules.cancellationPolicy,
    types,
    rooms: await sellableRoomsOf(tx, propertyId),
    prices: pricesOf(
      plans,
      types,
      rateRules,
      nightsOf(rules.today, addDays(rules.today, PRICED_DAYS)),
    ),
  };
};

/** What a property tells an OTA: its facts in the PMS, and its room types' photos in erxes. */
export const listingOf = async (orgId: string, propertyId: string): Promise<Listing> => {
  const loaded = await withOrg(orgId, (tx) => loadListing(tx, { orgId }, propertyId));
  const photos = await photoIdsOf(orgId, loaded.types);

  return {
    property: loaded.property,
    roomTypes: loaded.types.map((type) => ({
      ...type,
      rooms: loaded.rooms.get(type.id) ?? 0,
      photoIds: photos.get(type.id) ?? [],
    })),
    ratePlans: loaded.prices.map(({ plan, roomTypeIds }) => ({
      ...plan,
      cancellationPolicy: plan.cancellationPolicy.length ? plan.cancellationPolicy : loaded.terms,
      roomTypeIds,
    })),
    gaps: loaded.prices.flatMap((price) => price.gaps),
  };
};
