import { ORPCError } from '@orpc/server';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { roomTypes } from '#/db/schema/property.ts';
import { ratePlans } from '#/db/schema/rates.ts';
import { daysBetween } from '#/lib/dates.ts';
import { inOrder } from '#/lib/sequence.ts';
import { reads } from '#/orpc.ts';
import { loadProperty, rulesFor } from '../properties/properties.ts';
import { RoomType } from '../properties/roomTypes.ts';
import { PriceSnapshot, quote, type RatePlanRow, ratePlanColumns } from '../rates/quote.ts';
import { assertDates } from '../reservations/model.ts';
import { Day, Id, Money } from '../shared.ts';
import { type Night, nightsOfProperty, roomTypeColumns, type RoomTypeRow } from './availability.ts';
import { fail, found } from '#/errors.ts';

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
  mealPlan: z.string(),
  price: PriceSnapshot.nullable(),
  unavailable: z.string().nullable(),
});

const assertStay = (stay: { checkIn: string; checkOut: string }) => {
  const nights = daysBetween(stay.checkIn, stay.checkOut);

  if (nights < 1) throw fail('CHECK_OUT_BEFORE_CHECK_IN', 'Check-out must be after check-in');

  if (nights > 365) throw fail('TOO_MANY_DAYS', 'A stay is at most 365 nights', { max: 365 });
};

const freeOf = (nights: Night[]) =>
  nights.length ? Math.max(Math.min(...nights.map((night) => night.available)), 0) : 0;

const refusal = (error: unknown) => {
  if (error instanceof ORPCError && error.code === 'CONFLICT') return error.message;

  throw error;
};

interface Offered {
  plans: RatePlanRow[];
  roomType: RoomTypeRow;
  stay: z.infer<typeof Stay>;
  taxPercent: number;
  taxIncluded: boolean;
}

const offersFor = async (tx: Tx, { plans, roomType, stay, ...tax }: Offered) => {
  const offers: z.infer<typeof Offer>[] = [];

  await inOrder(plans, async (plan) => {
    const priced = await quote(tx, { ...stay, ...tax, plan, roomType, discount: 0 }).then(
      (price) => ({ price, unavailable: null }),
      (error: unknown) => ({ price: null, unavailable: refusal(error) }),
    );

    offers.push({
      ratePlanId: plan.id,
      ratePlanCode: plan.code,
      ratePlanName: plan.name,
      mealPlan: plan.mealPlan,
      ...priced,
    });
  });

  return offers;
};

export const SearchStay = Stay.extend({ roomTypeId: Id.optional() });

export const searchStay = async (
  tx: Tx,
  owner: { orgId: string },
  input: z.infer<typeof SearchStay>,
) => {
  assertStay(input);

  const property = await loadProperty(tx, input.propertyId);
  const rules = await rulesFor(tx, owner, property);

  assertDates(input, rules.today);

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
    .where(and(eq(ratePlans.propertyId, property.id), eq(ratePlans.status, 'active')))
    .orderBy(asc(ratePlans.name));

  const nights = await nightsOfProperty(tx, {
    propertyId: property.id,
    from: input.checkIn,
    to: input.checkOut,
    roomTypeIds: types.map((type) => type.id),
  });

  const items: {
    roomType: RoomTypeRow;
    available: number;
    nights: Night[];
    offers: z.infer<typeof Offer>[];
  }[] = [];

  await inOrder(types, async (roomType) => {
    const ofType = nights.filter((night) => night.roomTypeId === roomType.id);

    items.push({
      roomType,
      available: freeOf(ofType),
      nights: ofType,
      offers: await offersFor(tx, { plans, roomType, stay: input, ...rules }),
    });
  });

  return { currency: property.currency, items };
};

const search = reads(PERMISSIONS.view)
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
    }),
  )
  .handler(({ input, context: { tx, member } }) => searchStay(tx, member, input));

const quoteStay = reads(PERMISSIONS.view)
  .input(Stay.extend({ roomTypeId: Id, ratePlanId: Id, discount: Money.default(0) }))
  .output(z.object({ currency: z.string(), available: z.int(), price: PriceSnapshot }))
  .handler(async ({ input, context: { tx, member } }) => {
    assertStay(input);

    const property = await loadProperty(tx, input.propertyId);
    const rules = await rulesFor(tx, member, property);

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
      }),
    };
  });

export const availabilityProcedures = { search };

export const accommodationProcedures = { quote: quoteStay };
