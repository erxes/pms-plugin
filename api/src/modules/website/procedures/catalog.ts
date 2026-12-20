import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { type Tx, withOrg } from '#/db/client.ts';
import { MEAL_PLANS, ratePlans } from '#/db/schema/rates.ts';
import { roomTypeColumns } from '#/modules/inventory/availability.ts';
import { fromPrices } from '#/modules/rates/services/fromPrice.ts';
import { ratePlanColumns } from '#/modules/rates/services/quote.ts';
import { properties, PROPERTY_TYPES, roomTypes } from '#/db/schema/property.ts';
import { searchStay } from '#/modules/inventory/procedures/search.ts';
import { rulesFor } from '#/modules/properties/procedures/properties.ts';
import { offeredTransfer, PublicBankAccount } from '#/modules/properties/rules/bankTransfer.ts';
import { type Language, inLanguage, InLanguage, languageOf } from '#/lib/translations.ts';
import { Day, Id } from '#/lib/validation.ts';
import { type Site, site, siteReadsCore } from '../middleware/site.ts';
import { photosOf } from '../services/photos.ts';
import { fail } from '#/lib/errors.ts';

const Tier = z.object({ withinDays: z.int(), penaltyPercent: z.int() });

const PublicRoomType = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  description: z.string(),
  baseOccupancy: z.int(),
  maxAdults: z.int(),
  maxChildren: z.int(),
  maxOccupancy: z.int(),
  bedConfiguration: z.string(),
  amenities: z.array(z.string()),
  /** Photo addresses for `<img src>`, main image first; they need no key. */
  images: z.array(z.string()),
  /** The lowest night's price over the next 60 nights, for one adult; null: none is priced. */
  fromPrice: z.int().nullable(),
});

const PublicRatePlan = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  description: z.string(),
  mealPlan: z.enum(MEAL_PLANS),
  minStay: z.int(),
  maxStay: z.int().nullable(),
  depositPercent: z.int(),
  cancellationPolicy: z.array(Tier),
});

const PropertySummary = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  type: z.enum(PROPERTY_TYPES),
  city: z.string(),
  country: z.string(),
  currency: z.string(),
});

const PublicProperty = PropertySummary.extend({
  description: z.string(),
  address: z.string(),
  phone: z.string(),
  email: z.string(),
  timezone: z.string(),
  amenities: z.array(z.string()),
  policies: z.string(),
  checkInTime: z.string(),
  checkOutTime: z.string(),
  taxPercent: z.number(),
  taxIncluded: z.boolean(),
  roomTypes: z.array(PublicRoomType),
  ratePlans: z.array(PublicRatePlan),
  /** The account a guest may transfer to when booking (`payBy: bank_transfer`); null: not offered. */
  bankTransfer: PublicBankAccount.nullable(),
});

const noSuchProperty = () => fail('NOT_FOUND', 'No such property', { record: 'property' });

const allowedTo = (current: Site) =>
  and(eq(properties.status, 'active'), eq(properties.id, current.propertyId));

export const propertyFor = async (tx: Tx, current: Site, id: string) => {
  const [row] = await tx
    .select()
    .from(properties)
    .where(and(eq(properties.id, id), allowedTo(current)));

  if (!row) throw noSuchProperty();

  return row;
};

/** A room type of the site's property `propertyId`; another property's is not found. */
export const roomTypeFor = async (tx: Tx, propertyId: string, id: string) => {
  const [row] = await tx
    .select({ id: roomTypes.id })
    .from(roomTypes)
    .where(and(eq(roomTypes.id, id), eq(roomTypes.propertyId, propertyId)));

  if (!row) throw fail('NOT_FOUND', 'No such room type', { record: 'room_type' });

  return row;
};

const list = site('catalog')
  .route({
    method: 'GET',
    path: '/properties',
    tags: ['Catalog'],
    summary: "List the hotel's properties shown on the website",
  })
  .input(InLanguage)
  .output(z.object({ items: z.array(PropertySummary) }))
  .handler(async ({ input, context: { tx, site: current } }) => {
    const language = languageOf(input.lang);
    const items = await tx.select().from(properties).where(allowedTo(current));

    return { items: items.map((property) => inLanguage(property, language)) };
  });

/** The property's details from PMS's own tables; photos come from erxes after. */
const detailsOf = async (tx: Tx, current: Site, id: string, language: Language | undefined) => {
  const property = inLanguage(await propertyFor(tx, current, id), language);
  const rules = await rulesFor(tx, property);

  const types = await tx
    .select(roomTypeColumns)
    .from(roomTypes)
    .where(and(eq(roomTypes.propertyId, property.id), eq(roomTypes.status, 'active')))
    .orderBy(asc(roomTypes.name));

  const plans = await tx
    .select(ratePlanColumns)
    .from(ratePlans)
    .where(and(eq(ratePlans.propertyId, property.id), eq(ratePlans.status, 'active')))
    .orderBy(asc(ratePlans.name));

  const prices = await fromPrices(tx, {
    propertyId: property.id,
    today: rules.today,
    types,
    plans,
  });

  return {
    ...property,
    ...rules,
    roomTypes: types.map((type) => ({
      ...inLanguage(type, language),
      fromPrice: prices.get(type.id) ?? null,
    })),
    ratePlans: plans.map((plan) => ({
      ...inLanguage(plan, language),
      cancellationPolicy: plan.cancellationPolicy.length
        ? plan.cancellationPolicy
        : rules.cancellationPolicy,
    })),
    bankTransfer: await offeredTransfer(tx, property),
  };
};

const get = siteReadsCore('catalog')
  .route({
    method: 'GET',
    path: '/properties/{id}',
    tags: ['Catalog'],
    summary: 'Get a property with its room types, photos, rate plans and payment options',
  })
  .input(InLanguage.extend({ id: Id }))
  .output(PublicProperty)
  .handler(async ({ input, context: { site: current } }) => {
    const language = languageOf(input.lang);

    const details = await withOrg(current.orgId, (tx) =>
      detailsOf(tx, current, input.id, language),
    );

    const photos = await photosOf(current.orgId, details.roomTypes);

    return {
      ...details,
      roomTypes: details.roomTypes.map((type) => ({ ...type, images: photos.get(type.id) ?? [] })),
    };
  });

const Count = (max: number, fallback: number) =>
  z.coerce.number().int().min(0).max(max).default(fallback);

const Offer = z.object({
  ratePlanId: z.string(),
  ratePlanName: z.string(),
  mealPlan: z.string(),
  price: z
    .object({
      /** basePrice is the night's price before an automatic discount, when one applies. */
      nights: z.array(
        z.object({ date: z.string(), price: z.int(), basePrice: z.int().optional() }),
      ),
      roomTotal: z.int(),
      tax: z.int(),
      taxIncluded: z.boolean(),
      total: z.int(),
    })
    .nullable(),
  unavailable: z.string().nullable(),
});

const availability = site('availability')
  .route({
    method: 'GET',
    path: '/availability',
    tags: ['Availability'],
    summary:
      "Find free rooms (availability) of each room type for YYYY-MM-DD dates, with each rate plan's price and meal plan",
  })
  .input(
    InLanguage.extend({
      propertyId: Id,
      checkIn: Day,
      checkOut: Day,
      adults: Count(50, 1).pipe(z.int().min(1)),
      children: Count(50, 0),
      roomTypeId: Id.optional(),
    }),
  )
  .output(
    z.object({
      currency: z.string(),
      items: z.array(
        z.object({
          roomTypeId: z.string(),
          roomTypeName: z.string(),
          available: z.int(),
          offers: z.array(Offer),
        }),
      ),
    }),
  )
  .handler(async ({ input, context: { tx, site: current } }) => {
    await propertyFor(tx, current, input.propertyId);

    if (input.roomTypeId) await roomTypeFor(tx, input.propertyId, input.roomTypeId);

    const language = languageOf(input.lang);
    const found = await searchStay(tx, current, input, language);

    return {
      currency: found.currency,
      items: found.items.map(({ roomType, available, offers }) => ({
        roomTypeId: roomType.id,
        roomTypeName: inLanguage(roomType, language).name,
        available,
        offers: available > 0 ? offers : [],
      })),
    };
  });

export const websiteCatalog = { properties: { list, get }, availability };
