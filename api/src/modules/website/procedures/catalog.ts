import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { MEAL_PLANS, ratePlans } from '#/db/schema/rates.ts';
import { properties, PROPERTY_TYPES, roomTypes } from '#/db/schema/property.ts';
import { searchStay } from '#/modules/inventory/procedures/search.ts';
import { rulesFor } from '#/modules/properties/procedures/properties.ts';
import { offeredTransfer, PublicBankAccount } from '#/modules/properties/rules/bankTransfer.ts';
import { Day, Id } from '#/lib/validation.ts';
import { type Site, site } from '../middleware/site.ts';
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

const list = site('catalog')
  .route({ method: 'GET', path: '/properties', tags: ['Catalog'] })
  .output(z.object({ items: z.array(PropertySummary) }))
  .handler(async ({ context: { tx, site: current } }) => ({
    items: await tx.select().from(properties).where(allowedTo(current)),
  }));

const get = site('catalog')
  .route({ method: 'GET', path: '/properties/{id}', tags: ['Catalog'] })
  .input(z.object({ id: Id }))
  .output(PublicProperty)
  .handler(async ({ input, context: { tx, site: current } }) => {
    const property = await propertyFor(tx, current, input.id);
    const rules = await rulesFor(tx, current, property);

    const types = await tx
      .select()
      .from(roomTypes)
      .where(and(eq(roomTypes.propertyId, property.id), eq(roomTypes.status, 'active')))
      .orderBy(asc(roomTypes.name));

    const plans = await tx
      .select()
      .from(ratePlans)
      .where(and(eq(ratePlans.propertyId, property.id), eq(ratePlans.status, 'active')))
      .orderBy(asc(ratePlans.name));

    return {
      ...property,
      ...rules,
      roomTypes: types,
      ratePlans: plans.map((plan) => ({
        ...plan,
        cancellationPolicy: plan.cancellationPolicy.length
          ? plan.cancellationPolicy
          : rules.cancellationPolicy,
      })),
      bankTransfer: await offeredTransfer(tx, current.orgId, property),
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
      nights: z.array(z.object({ date: z.string(), price: z.int() })),
      roomTotal: z.int(),
      tax: z.int(),
      taxIncluded: z.boolean(),
      total: z.int(),
    })
    .nullable(),
  unavailable: z.string().nullable(),
});

const availability = site('availability')
  .route({ method: 'GET', path: '/availability', tags: ['Availability'] })
  .input(
    z.object({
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

    const found = await searchStay(tx, current, input);

    return {
      currency: found.currency,
      items: found.items.map(({ roomType, available, offers }) => ({
        roomTypeId: roomType.id,
        roomTypeName: roomType.name,
        available,
        offers: available > 0 ? offers : [],
      })),
    };
  });

export const websiteCatalog = { properties: { list, get }, availability };
