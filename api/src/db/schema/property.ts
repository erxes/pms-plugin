import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type { PropertyTexts, RoomTypeTexts } from '#/lib/translations.ts';
import { base, money, percent, table, translations } from '../table.ts';

export const PROPERTY_TYPES = [
  'hotel',
  'resort',
  'camp',
  'apartment',
  'serviced_apartment',
  'guesthouse',
  'other',
] as const;

export const PROPERTY_STATUSES = ['active', 'archived'] as const;
export const PROPERTY_MODES = ['single', 'multi'] as const;
export const ROOM_TYPE_STATUSES = ['active', 'inactive'] as const;
export const ROOM_STATUSES = ['vacant_clean', 'vacant_dirty', 'occupied', 'inspected'] as const;
export const BLOCK_KINDS = ['out_of_order', 'out_of_service'] as const;
export const ROOM_STATES = [...ROOM_STATUSES, ...BLOCK_KINDS] as const;
export const READY_STATUSES = ['vacant_clean', 'inspected'] as const;
export const NO_SHOW_CHARGES = ['none', 'first_night', 'full'] as const;
export const OCCUPANCY_BASES = ['sellable', 'all'] as const;
export const PAYMENT_METHODS = ['invoice', 'cash', 'card', 'bank_transfer', 'other'] as const;
export const GUEST_DETAILS = ['phone', 'email', 'nationality', 'document'] as const;

export interface CancellationTier {
  withinDays: number;
  penaltyPercent: number;
}

/** The columns of a property's settings, and of the retired workspace row they came from. */
const settingColumns = () => ({
  reservationPrefix: text().notNull().default('RS'),
  folioPrefix: text().notNull().default('FO'),
  maintenancePrefix: text().notNull().default('MO'),
  checkPrefix: text().notNull().default('CH'),
  reservationNumberFormat: text().notNull().default('{prefix}-{year}{month}{day}-{number}'),
  reservationNumberDigits: integer().notNull().default(4),
  nextReservationNumber: integer().notNull().default(1),
  nextFolioNumber: integer().notNull().default(1),
  nextMaintenanceNumber: integer().notNull().default(1),
  nextCheckNumber: integer().notNull().default(1),
  holdMinutes: integer().notNull().default(30),
  checkInTime: text().notNull().default('14:00'),
  checkOutTime: text().notNull().default('12:00'),
  taxPercent: percent().notNull().default(0),
  taxIncluded: boolean().notNull().default(true),
  requireInspection: boolean().notNull().default(false),
  settleAtCheckOut: boolean().notNull().default(true),
  noShowCharge: text({ enum: NO_SHOW_CHARGES }).notNull().default('first_night'),
  occupancyBase: text({ enum: OCCUPANCY_BASES }).notNull().default('sellable'),
  /** The hour, in each property's time, at which the day before is closed and locked. */
  dayClosesAt: text().notNull().default('04:00'),
  /** Whether closing a day marks the confirmed guests who never came as no-shows. */
  autoNoShow: boolean().notNull().default(false),
  cancellationPolicy: jsonb().$type<CancellationTier[]>().notNull().default([]),
  paymentMethods: text({ enum: PAYMENT_METHODS })
    .array()
    .notNull()
    .default([...PAYMENT_METHODS]),
  requiredGuestDetails: text({ enum: GUEST_DETAILS }).array().notNull().default([]),
  notifications: jsonb().$type<Record<string, unknown>[]>().notNull().default([]),
  guestMessages: jsonb().$type<Record<string, unknown>[]>().notNull().default([]),
});

/**
 * Retired: each property has its own settings (`propertySettings`). Only its folio, work order and
 * check counters still number documents, which are unique across the organisation.
 */
export const settings = table(
  'settings',
  {
    ...base(),
    propertyMode: text({ enum: PROPERTY_MODES }),
    ...settingColumns(),
    paymentGatewayIds: text().array().notNull().default([]),
  },
  (t) => [
    uniqueIndex('pms_settings_org_key').on(t.orgId),
    check('pms_settings_payment_methods_check', sql`cardinality(${t.paymentMethods}) > 0`),
  ],
);

export const properties = table(
  'properties',
  {
    ...base(),
    code: text().notNull(),
    name: text().notNull(),
    type: text({ enum: PROPERTY_TYPES }).notNull().default('hotel'),
    description: text().notNull().default(''),
    address: text().notNull().default(''),
    city: text().notNull().default(''),
    country: text().notNull().default(''),
    /** The province or state, for the OTAs' address. */
    region: text().notNull().default(''),
    postalCode: text().notNull().default(''),
    latitude: numeric({ precision: 9, scale: 6, mode: 'number' }),
    longitude: numeric({ precision: 9, scale: 6, mode: 'number' }),
    /** Official stars, 1 to 5; null: not rated. */
    starRating: integer(),
    phone: text().notNull().default(''),
    email: text().notNull().default(''),
    timezone: text().notNull(),
    currency: text().notNull(),
    amenities: text().array().notNull().default([]),
    policies: text().notNull().default(''),
    translations: translations<PropertyTexts>(),
    status: text({ enum: PROPERTY_STATUSES }).notNull().default('active'),
    archivedAt: timestamp({ withTimezone: true }),
    holdMinutes: integer(),
    checkInTime: text(),
    checkOutTime: text(),
    taxPercent: percent(),
    taxIncluded: boolean(),
    requireInspection: boolean(),
    dayClosesAt: text(),
    autoNoShow: boolean(),
    requiredGuestDetails: text({ enum: GUEST_DETAILS }).array(),
    reservationPrefix: text(),
    folioPrefix: text(),
    maintenancePrefix: text(),
    checkPrefix: text(),
    /** Core's gateways the property's invoices go through, the first shown first; none: the default. */
    paymentGatewayIds: text().array().notNull().default([]),
    /** Alternate accounts for invoices without a tax receipt, one per gateway kind. */
    noReceiptGatewayIds: text().array().notNull().default([]),
    /** Core's eBarimt config that issues its receipts; null: the organisation's default. */
    ebarimtId: text(),
    /** Whether guests may pay by bank transfer to the account below; offered only when complete. */
    bankTransferOn: boolean().notNull().default(false),
    /** The account's bank, by its interbank code (`@erxes/core-contract/mongolianBanks`). */
    bankCode: text(),
    bankAccountNumber: text().notNull().default(''),
    /** The account holder's name, as the guest's bank shows it. */
    bankRecipient: text().notNull().default(''),
    createdBy: text().notNull(),
  },
  (t) => [
    uniqueIndex('pms_properties_org_code_key').on(t.orgId, sql`lower(${t.code})`),
    index('pms_properties_org_created_idx').on(t.orgId, t.createdAt.desc(), t.id.desc()),
    unique('pms_properties_org_id_key').on(t.orgId, t.id),
  ],
);

/** A new room type's occupancy when none is given: two people, both adults. */
/** A property's own settings: numbering, times, tax, payment methods and notices. */
export const propertySettings = table(
  'property_settings',
  {
    ...base(),
    propertyId: text().notNull(),
    ...settingColumns(),
    /** Whether desk and restaurant payments are taken on counted cash drawer shifts. */
    cashShifts: boolean().notNull().default(false),
    /** Foreign currencies (ISO 4217) the desk takes in cash, converted at core's rate for the day. */
    cashCurrencies: text().array().notNull().default([]),
    /**
     * A refund, void, discount or rate cut above this amount (minor units) waits for a second
     * member's approval (`modules/approvals`); 0: none waits.
     */
    approvalLimit: money().notNull().default(0),
  },
  (t) => [
    uniqueIndex('pms_property_settings_org_property_key').on(t.orgId, t.propertyId),
    check('pms_property_settings_payment_methods_check', sql`cardinality(${t.paymentMethods}) > 0`),
    foreignKey({
      name: 'pms_property_settings_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }).onDelete('cascade'),
  ],
);

export const ROOM_TYPE_OCCUPANCY = { baseOccupancy: 2, maxAdults: 2, maxOccupancy: 2 } as const;

export const roomTypes = table(
  'room_types',
  {
    ...base(),
    propertyId: text().notNull(),
    code: text().notNull(),
    name: text().notNull(),
    description: text().notNull().default(''),
    baseOccupancy: integer().notNull().default(ROOM_TYPE_OCCUPANCY.baseOccupancy),
    maxAdults: integer().notNull().default(ROOM_TYPE_OCCUPANCY.maxAdults),
    maxChildren: integer().notNull().default(0),
    maxOccupancy: integer().notNull().default(ROOM_TYPE_OCCUPANCY.maxOccupancy),
    bedConfiguration: text().notNull().default(''),
    /** Floor area in square metres. */
    sizeSqm: integer(),
    amenities: text().array().notNull().default([]),
    /** What a housekeeper checks off when cleaning a room of this type, copied onto each task. */
    cleaningChecklist: text().array().notNull().default([]),
    translations: translations<RoomTypeTexts>(),
    status: text({ enum: ROOM_TYPE_STATUSES }).notNull().default('active'),
    productId: text(),
    syncedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('pms_room_types_org_property_code_key').on(
      t.orgId,
      t.propertyId,
      sql`lower(${t.code})`,
    ),
    unique('pms_room_types_org_id_key').on(t.orgId, t.id),
    index('pms_room_types_org_product_idx').on(t.orgId, t.productId),
    foreignKey({
      name: 'pms_room_types_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }),
  ],
);

export const rooms = table(
  'rooms',
  {
    ...base(),
    propertyId: text().notNull(),
    roomTypeId: text().notNull(),
    number: text().notNull(),
    building: text().notNull().default(''),
    floor: text().notNull().default(''),
    status: text({ enum: ROOM_STATUSES }).notNull().default('vacant_clean'),
    sellable: boolean().notNull().default(true),
    notes: text().notNull().default(''),
    archivedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    uniqueIndex('pms_rooms_org_property_number_key')
      .on(t.orgId, t.propertyId, sql`lower(${t.number})`)
      .where(sql`${t.archivedAt} is null`),
    index('pms_rooms_org_type_idx').on(t.orgId, t.roomTypeId),
    unique('pms_rooms_org_id_key').on(t.orgId, t.id),
    foreignKey({
      name: 'pms_rooms_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }),
    foreignKey({
      name: 'pms_rooms_room_type_fk',
      columns: [t.orgId, t.roomTypeId],
      foreignColumns: [roomTypes.orgId, roomTypes.id],
    }),
  ],
);

export const roomBlocks = table(
  'room_blocks',
  {
    ...base(),
    roomId: text().notNull(),
    kind: text({ enum: BLOCK_KINDS }).notNull().default('out_of_order'),
    fromDate: date({ mode: 'string' }).notNull(),
    toDate: date({ mode: 'string' }),
    reason: text().notNull().default(''),
    maintenanceOrderId: text(),
    /** When the block's start was put on the room's timeline; unset while it lies ahead. */
    announcedAt: timestamp({ withTimezone: true }),
    releasedAt: timestamp({ withTimezone: true }),
    releasedBy: text(),
    createdBy: text().notNull(),
  },
  (t) => [
    index('pms_room_blocks_org_room_idx').on(t.orgId, t.roomId, t.fromDate),
    foreignKey({
      name: 'pms_room_blocks_room_fk',
      columns: [t.orgId, t.roomId],
      foreignColumns: [rooms.orgId, rooms.id],
    }),
  ],
);
