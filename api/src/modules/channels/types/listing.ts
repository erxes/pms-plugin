import { z } from 'zod';
import { Language } from '#/lib/translations.ts';
import { Property } from '#/modules/properties/procedures/properties.ts';
import { RoomType } from '#/modules/properties/procedures/roomTypes.ts';
import { RatePlan } from '#/modules/rates/procedures/plans.ts';

/** The facts an OTA asks of a property, a room type or a rate plan, as the PMS names them. */
export const LISTING_FIELDS = [
  'name',
  'description',
  'policies',
  'address',
  'city',
  'country',
  'location',
  'phone',
  'email',
  'starRating',
  'amenities',
  'bedConfiguration',
  'sizeSqm',
] as const;

const Placed = {
  /** An error keeps the listing from going live; a warning lowers its content score. */
  severity: z.enum(['error', 'warning']),
  /** The record to fix: the property, one of its room types or one of its rate plans. */
  target: z.enum(['property', 'roomType', 'ratePlan']),
  id: z.string(),
};

/**
 * One thing the OTA asks for that the property lacks. MISSING: a fact, or its text in a
 * language. FEW_PHOTOS: fewer room photos than its content score wants. NO_ROOM_TYPES: no
 * active room type has a room to sell. NO_ROOMS: the room type has no sellable room.
 * NO_RATE_PLANS: no active rate plan has prices. NO_RATES: no active plan prices the room
 * type. RATES_MISSING: the plan leaves nights of the coming year unpriced for a room type.
 */
export const ListingIssue = z.discriminatedUnion('code', [
  z.object({
    ...Placed,
    code: z.literal('MISSING'),
    field: z.enum(LISTING_FIELDS),
    /** The text is there, but not in this language. */
    language: Language.optional(),
  }),
  z.object({ ...Placed, code: z.literal('FEW_PHOTOS'), count: z.int(), min: z.int() }),
  z.object({ ...Placed, code: z.literal('NO_ROOM_TYPES') }),
  z.object({ ...Placed, code: z.literal('NO_ROOMS') }),
  z.object({ ...Placed, code: z.literal('NO_RATE_PLANS') }),
  z.object({ ...Placed, code: z.literal('NO_RATES') }),
  z.object({
    ...Placed,
    code: z.literal('RATES_MISSING'),
    roomTypeId: z.string(),
    nights: z.int(),
    /** The first night with no price. */
    from: z.iso.date(),
  }),
]);

export type ListingIssue = z.infer<typeof ListingIssue>;

export const ListingCheck = z.object({
  /** No issue is an error. */
  ready: z.boolean(),
  /** Errors first. */
  issues: z.array(ListingIssue),
});

const ListedProperty = Property.pick({
  id: true,
  code: true,
  name: true,
  type: true,
  description: true,
  address: true,
  city: true,
  region: true,
  postalCode: true,
  country: true,
  latitude: true,
  longitude: true,
  starRating: true,
  phone: true,
  email: true,
  timezone: true,
  currency: true,
  amenities: true,
  policies: true,
  translations: true,
}).extend({
  /** The property's own times, or the organisation's. */
  checkInTime: z.string(),
  checkOutTime: z.string(),
});

const ListedRoomType = RoomType.pick({
  id: true,
  code: true,
  name: true,
  description: true,
  baseOccupancy: true,
  maxAdults: true,
  maxChildren: true,
  maxOccupancy: true,
  bedConfiguration: true,
  sizeSqm: true,
  amenities: true,
  translations: true,
}).extend({
  /** Its sellable rooms. */
  rooms: z.int(),
  /** Its photos in erxes as file ids, main image first. */
  photoIds: z.array(z.string()),
});

const ListedRatePlan = RatePlan.pick({
  id: true,
  code: true,
  name: true,
  description: true,
  translations: true,
  mealPlan: true,
  minStay: true,
  maxStay: true,
  depositPercent: true,
  /** The plan's own terms, or the organisation's when it has none. */
  cancellationPolicy: true,
}).extend({
  /** The room types it has prices for. */
  roomTypeIds: z.array(z.string()),
});

/** What the hotel copies into an OTA's sign-up, with what is still missing. */
export const ListingPack = ListingCheck.extend({
  property: ListedProperty,
  roomTypes: z.array(ListedRoomType),
  ratePlans: z.array(ListedRatePlan),
});
