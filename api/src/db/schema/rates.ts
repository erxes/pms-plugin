import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  text,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type { DescribedTexts } from '#/lib/translations.ts';
import { base, money, percent, table, translations } from '../table.ts';
import { type CancellationTier, NO_SHOW_CHARGES, properties, roomTypes } from './property.ts';

export const MEAL_PLANS = [
  'room_only',
  'breakfast',
  'half_board',
  'full_board',
  'all_inclusive',
] as const;

export const RATE_PLAN_STATUSES = ['draft', 'active', 'inactive'] as const;

export const ratePlans = table(
  'rate_plans',
  {
    ...base(),
    propertyId: text().notNull(),
    code: text().notNull(),
    name: text().notNull(),
    description: text().notNull().default(''),
    translations: translations<DescribedTexts>(),
    mealPlan: text({ enum: MEAL_PLANS }).notNull().default('room_only'),
    minStay: integer().notNull().default(1),
    maxStay: integer(),
    depositPercent: integer().notNull().default(0),
    cancellationPolicy: jsonb().$type<CancellationTier[]>().notNull().default([]),
    /** What a no-show on this plan pays; null leaves it to the property's setting. */
    noShowCharge: text({ enum: NO_SHOW_CHARGES }),
    parentId: text(),
    adjustPercent: percent().notNull().default(0),
    status: text({ enum: RATE_PLAN_STATUSES }).notNull().default('draft'),
    createdBy: text().notNull(),
  },
  (t) => [
    uniqueIndex('pms_rate_plans_org_property_code_key').on(
      t.orgId,
      t.propertyId,
      sql`lower(${t.code})`,
    ),
    unique('pms_rate_plans_org_id_key').on(t.orgId, t.id),
    foreignKey({
      name: 'pms_rate_plans_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }),
    foreignKey({
      name: 'pms_rate_plans_parent_fk',
      columns: [t.orgId, t.parentId],
      foreignColumns: [t.orgId, t.id],
    }),
  ],
);

export const rates = table(
  'rates',
  {
    ...base(),
    ratePlanId: text().notNull(),
    roomTypeId: text().notNull(),
    amount: money().notNull(),
    extraAdult: money().notNull().default(0),
    extraChild: money().notNull().default(0),
    dateFrom: date({ mode: 'string' }),
    dateTo: date({ mode: 'string' }),
    daysOfWeek: integer().array(),
  },
  (t) => [
    index('pms_rates_org_plan_type_idx').on(t.orgId, t.ratePlanId, t.roomTypeId),
    foreignKey({
      name: 'pms_rates_rate_plan_fk',
      columns: [t.orgId, t.ratePlanId],
      foreignColumns: [ratePlans.orgId, ratePlans.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'pms_rates_room_type_fk',
      columns: [t.orgId, t.roomTypeId],
      foreignColumns: [roomTypes.orgId, roomTypes.id],
    }),
  ],
);

/** Who a restriction closes: every sale, or only the sales channel managers make on OTAs. */
export const RESTRICTION_SCOPES = ['everywhere', 'channels'] as const;

/**
 * Closes or limits a rate on some nights: stop sell, closed to arrival or departure, a shortest or
 * longest stay. A missing rate plan or room type means all of them. When several rows match a
 * night the strictest wins, and `everywhere` rows bind the desk and the website too.
 */
export const rateRestrictions = table(
  'rate_restrictions',
  {
    ...base(),
    propertyId: text().notNull(),
    ratePlanId: text(),
    roomTypeId: text(),
    appliesTo: text({ enum: RESTRICTION_SCOPES }).notNull().default('everywhere'),
    dateFrom: date({ mode: 'string' }).notNull(),
    dateTo: date({ mode: 'string' }).notNull(),
    daysOfWeek: integer().array(),
    stopSell: boolean().notNull().default(false),
    closedToArrival: boolean().notNull().default(false),
    closedToDeparture: boolean().notNull().default(false),
    minStay: integer(),
    maxStay: integer(),
    createdBy: text(),
  },
  (t) => [
    index('pms_rate_restrictions_org_property_dates_idx').on(
      t.orgId,
      t.propertyId,
      t.dateFrom,
      t.dateTo,
    ),
    check('pms_rate_restrictions_dates_check', sql`${t.dateTo} >= ${t.dateFrom}`),
    check(
      'pms_rate_restrictions_stay_check',
      sql`(${t.minStay} is null or ${t.minStay} >= 1) and (${t.maxStay} is null or ${t.maxStay} >= coalesce(${t.minStay}, 1))`,
    ),
    check(
      'pms_rate_restrictions_rule_check',
      sql`${t.stopSell} or ${t.closedToArrival} or ${t.closedToDeparture} or ${t.minStay} is not null or ${t.maxStay} is not null`,
    ),
    foreignKey({
      name: 'pms_rate_restrictions_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'pms_rate_restrictions_rate_plan_fk',
      columns: [t.orgId, t.ratePlanId],
      foreignColumns: [ratePlans.orgId, ratePlans.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'pms_rate_restrictions_room_type_fk',
      columns: [t.orgId, t.roomTypeId],
      foreignColumns: [roomTypes.orgId, roomTypes.id],
    }).onDelete('cascade'),
  ],
);
