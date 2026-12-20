import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { roomTypes } from '#/db/schema/property.ts';
import { MEAL_PLANS, ratePlans } from '#/db/schema/rates.ts';
import { inOrder } from '#/lib/sequence.ts';
import { inLanguage, type Language } from '#/lib/translations.ts';
import { reads } from '#/orpc.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { PriceSnapshot } from '#/db/schema/reservations.ts';
import { loadProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import { loadRoomType, RoomType } from '#/modules/properties/procedures/roomTypes.ts';
import { quote, ratePlanColumns } from '#/modules/rates/services/quote.ts';
import type { RatePlanRow } from '#/modules/rates/services/quote.ts';
import { loadRoomPricing, type RoomPricing } from '#/modules/rates/services/roomPricing.ts';
import { assertDates } from '#/modules/reservations/models/model.ts';
import { Day, Id, Money } from '#/lib/validation.ts';
import { BusyRoom, type Night } from '#/modules/inventory/types/availability.ts';
import {
  busyRooms,
  nextHoldChange,
  nextRoomHoldChange,
  nightsOfProperty,
} from '#/modules/inventory/queries/availability.ts';
import { roomTypeColumns } from '../availability.ts';
import type { RoomTypeRow } from '../availability.ts';
import { fail, found, isConflict } from '#/lib/errors.ts';

const Stay = z.object({
  propertyId: Id,
  checkIn: Day,
  checkOut: Day,
  adults: z.int().min(1).max(50).default(1),
  children: z.int().min(0).max(50).default(0),
});

const NightOut = z.object({
  night: z.string(),
  total: z.int(),
  blocked: z.int(),
  sold: z.int(),
  held: z.int(),
  available: z.int(),
});

const Offer = z.object({
  ratePlanId: z.string(),
  ratePlanCode: z.string(),
  ratePlanName: z.string(),
  mealPlan: z.enum(MEAL_PLANS),
  depositPercent: z.int(),
  price: PriceSnapshot.nullable(),
  unavailable: z.string().nullable(),
});

const freeOf = (nights: Night[]) =>
  nights.length ? Math.max(Math.min(...nights.map((night) => night.available)), 0) : 0;

const refusal = (error: unknown) => {
  if (isConflict(error)) return error.message;

  throw error;
};

interface Offered {
  plans: RatePlanRow[];
  roomType: RoomTypeRow;
  stay: z.infer<typeof Stay>;
  taxPercent: number;
  taxIncluded: boolean;
  pricing: RoomPricing;
}

const offersFor = async (
  tx: Tx,
  { plans, roomType, stay, ...tax }: Offered,
  language?: Language,
) => {
  const offers: z.infer<typeof Offer>[] = [];

  await inOrder(plans, async (plan) => {
    const priced = await quote(tx, { ...stay, ...tax, plan, roomType, discount: 0 }).then(
      (price) => ({ price, unavailable: null }),
      (error: unknown) => ({ price: null, unavailable: refusal(error) }),
    );

    offers.push({
      ratePlanId: plan.id,
      ratePlanCode: plan.code,
      ratePlanName: inLanguage(plan, language).name,
      mealPlan: plan.mealPlan,
      depositPercent: plan.depositPercent,
      ...priced,
    });
  });

  return offers;
};

export const SearchStay = Stay.extend({
  roomTypeId: Id.optional(),
  mealPlan: z
    .enum(MEAL_PLANS)
    .optional()
    .describe(
      'Only rate plans that include at least these meals: `breakfast` also finds half board, full board and all inclusive. Room types with no such plan are left out.',
    ),
  /** The reservation being edited: its own room is free for it. */
  exceptReservationId: Id.optional(),
});

export const searchStay = async (
  tx: Tx,
  owner: { orgId: string },
  input: z.infer<typeof SearchStay>,
  language?: Language,
) => {
  const property = await loadProperty(tx, input.propertyId);
  const rules = await rulesFor(tx, property);

  assertDates(input, rules.today);

  // A room type asked for by id is refused when it does not exist, as a hold for it would be.
  if (input.roomTypeId && (await loadRoomType(tx, input.roomTypeId)).propertyId !== property.id)
    throw fail('WRONG_PROPERTY', 'That room type is in another property', { field: 'roomTypeId' });

  const types = await tx
    .select(roomTypeColumns)
    .from(roomTypes)
    .where(
      and(
        eq(roomTypes.propertyId, property.id),
        eq(roomTypes.status, 'active'),
        input.roomTypeId ? eq(roomTypes.id, input.roomTypeId) : undefined,
      ),
    )
    .orderBy(asc(roomTypes.name));

  const plans = await tx
    .select(ratePlanColumns)
    .from(ratePlans)
    .where(
      and(
        eq(ratePlans.propertyId, property.id),
        eq(ratePlans.status, 'active'),
        input.mealPlan
          ? inArray(ratePlans.mealPlan, MEAL_PLANS.slice(MEAL_PLANS.indexOf(input.mealPlan)))
          : undefined,
      ),
    )
    .orderBy(asc(ratePlans.name));

  const nights = await nightsOfProperty(tx, {
    propertyId: property.id,
    from: input.checkIn,
    to: input.checkOut,
    roomTypeIds: types.map((type) => type.id),
    exceptReservationId: input.exceptReservationId,
  });

  const items: {
    roomType: RoomTypeRow;
    available: number;
    nights: Night[];
    offers: z.infer<typeof Offer>[];
  }[] = [];

  const pricing = await loadRoomPricing(tx, property.id);
  await inOrder(types, async (roomType) => {
    const ofType = nights.filter((night) => night.roomTypeId === roomType.id);

    const offers = await offersFor(
      tx,
      { plans, roomType, stay: input, pricing, ...rules },
      language,
    );

    if (input.mealPlan && !offers.length) return;

    items.push({ roomType, available: freeOf(ofType), nights: ofType, offers });
  });

  return { currency: property.currency, items };
};

const search = reads(PERMISSIONS.view)
  .use(inProperty())
  .route({
    summary:
      "Find free rooms (availability) of each room type for YYYY-MM-DD dates and a party of adults and children, with each active rate plan's price and meal plan, such as breakfast",
    description:
      '`available` is the rooms of the type free on every night. An offer with `unavailable` set cannot be sold, and the text says why. Prices are in minor units.',
  })
  .input(SearchStay)
  .output(
    z.object({
      currency: z.string(),
      items: z.array(
        z.object({
          roomType: RoomType,
          available: z.int(),
          nights: z.array(NightOut),
          offers: z.array(Offer),
        }),
      ),
      /** Milliseconds until a hold on these nights stops keeping rooms, or null. */
      nextChangeIn: z.int().nullable(),
    }),
  )
  .handler(async ({ input, context: { tx, member } }) => ({
    ...(await searchStay(tx, member, input)),
    nextChangeIn: await nextHoldChange(tx, {
      propertyId: input.propertyId,
      from: input.checkIn,
      to: input.checkOut,
    }),
  }));

const quoteStay = reads(PERMISSIONS.view)
  .use(inProperty())
  .route({
    summary:
      'Price a stay for one room type and rate plan over YYYY-MM-DD dates in minor units, with rooms free',
  })
  .input(
    Stay.extend({
      roomTypeId: Id,
      ratePlanId: Id,
      discount: Money.default(0),
      /** The guest's own price: rules for some guests count. */
      customerId: Id.nullish(),
    }),
  )
  .output(z.object({ currency: z.string(), available: z.int(), price: PriceSnapshot }))
  .handler(async ({ input, context: { tx, member } }) => {
    const property = await loadProperty(tx, input.propertyId);
    const rules = await rulesFor(tx, property);

    assertDates(input, rules.today);

    const [roomType] = await tx
      .select(roomTypeColumns)
      .from(roomTypes)
      .where(and(eq(roomTypes.id, input.roomTypeId), eq(roomTypes.propertyId, property.id)));

    const [plan] = await tx
      .select(ratePlanColumns)
      .from(ratePlans)
      .where(and(eq(ratePlans.id, input.ratePlanId), eq(ratePlans.propertyId, property.id)));

    const type = found(roomType, 'room_type');

    const nights = await nightsOfProperty(tx, {
      propertyId: property.id,
      from: input.checkIn,
      to: input.checkOut,
      roomTypeIds: [type.id],
    });

    return {
      currency: property.currency,
      available: freeOf(nights),
      price: await quote(tx, {
        ...input,
        ...rules,
        plan: found(plan, 'rate_plan'),
        roomType: type,
        booker: { orgId: member.orgId, customerId: input.customerId ?? null },
      }),
    };
  });

// It names the reservations in each room, so it needs the reservation view.
const freeRooms = reads(PERMISSIONS.reservationView)
  .use(inProperty())
  .route({
    summary:
      'List the sellable rooms of a property with the YYYY-MM-DD nights each is booked or blocked in a range, leaving out the reservations being edited',
  })
  .input(
    z
      .object({
        propertyId: Id,
        from: Day,
        to: Day,
        roomTypeId: Id.optional(),
        except: z.array(Id).max(500).default([]),
      })
      .refine((range) => range.from < range.to, { message: 'to must be after from', path: ['to'] }),
  )
  .output(z.object({ rooms: z.array(BusyRoom), nextChangeIn: z.int().nullable() }))
  .handler(async ({ input, context: { tx } }) => ({
    rooms: await busyRooms(tx, input),
    nextChangeIn: await nextRoomHoldChange(tx, input),
  }));

export const availabilityProcedures = { search, rooms: freeRooms };

export const accommodationProcedures = { quote: quoteStay };
