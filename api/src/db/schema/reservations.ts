import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { base, money, table } from '../table.ts';
import { channelBookings } from './channelBookings.ts';
import { customers } from './customers.ts';
import { type CancellationTier, properties, rooms, roomTypes } from './property.ts';
import { ratePlans } from './rates.ts';

export const HOLD_STATUSES = ['active', 'confirmed', 'released'] as const;

export const RESERVATION_STATUSES = [
  'pending',
  'confirmed',
  'checked_in',
  'checked_out',
  'cancelled',
  'no_show',
] as const;

export const CHANNELS = ['direct', 'walk_in', 'phone', 'website', 'ota', 'agent', 'api'] as const;
export const STAY_STATUSES = ['in_house', 'checked_out'] as const;

export const PriceSnapshot = z.object({
  ratePlanId: z.string(),
  ratePlanCode: z.string(),
  ratePlanName: z.string(),
  mealPlan: z.string(),
  nights: z.array(
    z.object({
      date: z.string(),
      rateId: z.string(),
      price: z.int(),
      tax: z.int(),
      /** The original tariff when a pricing rule changed this night's agreed price. */
      basePrice: z.int().optional(),
    }),
  ),
  roomTotal: z.int(),
  discount: z.int(),
  taxPercent: z.number(),
  taxIncluded: z.boolean(),
  tax: z.int(),
  total: z.int(),
  quotedAt: z.string(),
});

export type PriceSnapshot = z.infer<typeof PriceSnapshot>;

export const reservationNumberSequences = table(
  'reservation_number_sequences',
  {
    ...base(),
    propertyId: text().notNull(),
    scope: text().notNull(),
    counter: bigint({ mode: 'number' }).notNull(),
  },
  (t) => [
    uniqueIndex('pms_reservation_number_sequences_org_property_scope_key').on(
      t.orgId,
      t.propertyId,
      t.scope,
    ),
    foreignKey({
      name: 'pms_reservation_number_sequences_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }).onDelete('cascade'),
  ],
);

export const holds = table(
  'holds',
  {
    ...base(),
    propertyId: text().notNull(),
    roomTypeId: text().notNull(),
    checkIn: date({ mode: 'string' }).notNull(),
    checkOut: date({ mode: 'string' }).notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    status: text({ enum: HOLD_STATUSES }).notNull().default('active'),
    reservationId: text(),
    externalReference: text(),
    idempotencyKey: text(),
    createdBy: text().notNull(),
  },
  (t) => [
    index('pms_holds_org_type_idx').on(t.orgId, t.roomTypeId, t.status, t.checkIn),
    uniqueIndex('pms_holds_org_idempotency_key')
      .on(t.orgId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    check('pms_holds_dates_check', sql`${t.checkOut} > ${t.checkIn}`),
    foreignKey({
      name: 'pms_holds_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }),
    foreignKey({
      name: 'pms_holds_room_type_fk',
      columns: [t.orgId, t.roomTypeId],
      foreignColumns: [roomTypes.orgId, roomTypes.id],
    }),
  ],
);

// drizzle/0011 adds pms_reservations_room_no_overlap: no two confirmed or checked-in
// reservations share a night in one room (EXCLUDE, which drizzle can't declare).
export const reservations = table(
  'reservations',
  {
    ...base(),
    number: text().notNull(),
    propertyId: text().notNull(),
    roomTypeId: text().notNull(),
    roomId: text(),
    ratePlanId: text().notNull(),
    groupId: text(),
    groupName: text().notNull().default(''),
    channel: text({ enum: CHANNELS }).notNull().default('direct'),
    customerId: text(),
    /** The core company the booking is for, when a company books or pays; null for an individual. */
    companyId: text(),
    checkIn: date({ mode: 'string' }).notNull(),
    checkOut: date({ mode: 'string' }).notNull(),
    adults: integer().notNull().default(1),
    children: integer().notNull().default(0),
    status: text({ enum: RESERVATION_STATUSES }).notNull().default('pending'),
    heldUntil: timestamp({ withTimezone: true }),
    currency: text().notNull(),
    price: jsonb().$type<PriceSnapshot>().notNull(),
    totalAmount: money().notNull(),
    depositAmount: money().notNull().default(0),
    cancellationPolicy: jsonb().$type<CancellationTier[]>().notNull().default([]),
    specialRequests: text().notNull().default(''),
    notes: text().notNull().default(''),
    externalReference: text(),
    /** The OTA booking it came from, when a channel manager sent it. */
    channelBookingId: text(),
    idempotencyKey: text(),
    confirmedAt: timestamp({ withTimezone: true }),
    cancelledAt: timestamp({ withTimezone: true }),
    cancelReason: text(),
    archivedAt: timestamp({ withTimezone: true }),
    createdBy: text().notNull(),
  },
  (t) => [
    uniqueIndex('pms_reservations_org_property_number_key').on(t.orgId, t.propertyId, t.number),
    uniqueIndex('pms_reservations_org_property_idempotency_key')
      .on(t.orgId, t.propertyId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    index('pms_reservations_org_created_idx').on(t.orgId, t.createdAt.desc(), t.id.desc()),
    index('pms_reservations_org_property_dates_idx').on(
      t.orgId,
      t.propertyId,
      t.checkIn,
      t.checkOut,
    ),
    index('pms_reservations_org_room_idx').on(t.orgId, t.roomId, t.checkIn),
    index('pms_reservations_org_customer_idx').on(t.orgId, t.customerId),
    index('pms_reservations_org_group_idx').on(t.orgId, t.groupId),
    index('pms_reservations_org_company_idx').on(t.orgId, t.companyId),
    unique('pms_reservations_org_id_key').on(t.orgId, t.id),
    check('pms_reservations_dates_check', sql`${t.checkOut} > ${t.checkIn}`),
    foreignKey({
      name: 'pms_reservations_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }),
    foreignKey({
      name: 'pms_reservations_room_type_fk',
      columns: [t.orgId, t.roomTypeId],
      foreignColumns: [roomTypes.orgId, roomTypes.id],
    }),
    foreignKey({
      name: 'pms_reservations_room_fk',
      columns: [t.orgId, t.roomId],
      foreignColumns: [rooms.orgId, rooms.id],
    }),
    index('pms_reservations_org_channel_booking_idx')
      .on(t.orgId, t.channelBookingId)
      .where(sql`${t.channelBookingId} is not null`),
    foreignKey({
      name: 'pms_reservations_channel_booking_fk',
      columns: [t.orgId, t.channelBookingId],
      foreignColumns: [channelBookings.orgId, channelBookings.id],
    }),
    foreignKey({
      name: 'pms_reservations_rate_plan_fk',
      columns: [t.orgId, t.ratePlanId],
      foreignColumns: [ratePlans.orgId, ratePlans.id],
    }),
  ],
);

export const reservationGuests = table(
  'reservation_guests',
  {
    ...base(),
    reservationId: text().notNull(),
    customerId: text(),
    isPrimary: boolean().notNull().default(false),
  },
  (t) => [
    uniqueIndex('pms_reservation_guests_org_customer_key').on(
      t.orgId,
      t.reservationId,
      t.customerId,
    ),
    index('pms_reservation_guests_org_customer_idx').on(t.orgId, t.customerId),
    foreignKey({
      name: 'pms_reservation_guests_customer_fk',
      columns: [t.orgId, t.customerId],
      foreignColumns: [customers.orgId, customers.customerId],
    }).onUpdate('cascade'),
    uniqueIndex('pms_reservation_guests_org_primary_key')
      .on(t.orgId, t.reservationId)
      .where(sql`${t.isPrimary}`),
    foreignKey({
      name: 'pms_reservation_guests_reservation_fk',
      columns: [t.orgId, t.reservationId],
      foreignColumns: [reservations.orgId, reservations.id],
    }).onDelete('cascade'),
  ],
);

export const stays = table(
  'stays',
  {
    ...base(),
    reservationId: text().notNull(),
    propertyId: text().notNull(),
    roomId: text().notNull(),
    status: text({ enum: STAY_STATUSES }).notNull().default('in_house'),
    checkedInAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    checkedOutAt: timestamp({ withTimezone: true }),
    checkedInBy: text().notNull(),
    checkedOutBy: text(),
    idVerified: boolean().notNull().default(false),
    notes: text().notNull().default(''),
  },
  (t) => [
    uniqueIndex('pms_stays_org_reservation_key').on(t.orgId, t.reservationId),
    index('pms_stays_org_property_status_idx').on(t.orgId, t.propertyId, t.status),
    index('pms_stays_org_room_idx').on(t.orgId, t.roomId, t.status),
    unique('pms_stays_org_id_key').on(t.orgId, t.id),
    foreignKey({
      name: 'pms_stays_reservation_fk',
      columns: [t.orgId, t.reservationId],
      foreignColumns: [reservations.orgId, reservations.id],
    }),
    foreignKey({
      name: 'pms_stays_room_fk',
      columns: [t.orgId, t.roomId],
      foreignColumns: [rooms.orgId, rooms.id],
    }),
  ],
);

export const stayRooms = table(
  'stay_rooms',
  {
    ...base(),
    stayId: text().notNull(),
    roomId: text().notNull(),
    fromAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    toAt: timestamp({ withTimezone: true }),
    reason: text().notNull().default(''),
    movedBy: text().notNull(),
  },
  (t) => [
    index('pms_stay_rooms_org_stay_idx').on(t.orgId, t.stayId, t.fromAt),
    index('pms_stay_rooms_org_room_idx').on(t.orgId, t.roomId, t.fromAt),
    foreignKey({
      name: 'pms_stay_rooms_stay_fk',
      columns: [t.orgId, t.stayId],
      foreignColumns: [stays.orgId, stays.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'pms_stay_rooms_room_fk',
      columns: [t.orgId, t.roomId],
      foreignColumns: [rooms.orgId, rooms.id],
    }),
  ],
);
