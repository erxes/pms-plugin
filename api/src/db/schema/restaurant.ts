import { sql } from 'drizzle-orm';
import {
  boolean,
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
import type { Point } from '#/modules/restaurant/rules/outline.ts';
import type { DescribedTexts, NamedTexts } from '#/lib/translations.ts';
import { base, money, table, translations } from '../table.ts';
import { properties } from './property.ts';

/**
 * A restaurant or bar of a property. It is turned off, never deleted. `quickNotes` are the notes a
 * waiter adds to a line with a tap ("No onion"), in order. Tables are booked within its hours, local
 * times at the property; `closesAt` before `opensAt` closes after midnight, and the same time is open
 * round the clock. A booking lasts `bookingMinutes` unless staff set its end. Its goods leave
 * core's stock at its place: a core branch and department pair (`branchId`, `departmentId`). With
 * neither it sells from the organisation's only place, until another outlet names one.
 */
export const outlets = table(
  'outlets',
  {
    ...base(),
    propertyId: text().notNull(),
    name: text().notNull(),
    translations: translations<NamedTexts>(),
    active: boolean().notNull().default(true),
    quickNotes: text().array().notNull().default([]),
    opensAt: text().notNull().default('10:00'),
    closesAt: text().notNull().default('22:00'),
    bookingMinutes: integer().notNull().default(120),
    /** Core's branch and department (org units), one place, whose stock the outlet sells from. */
    branchId: text(),
    departmentId: text(),
  },
  (t) => [
    index('pms_outlets_org_property_idx').on(t.orgId, t.propertyId),
    unique('pms_outlets_org_id_key').on(t.orgId, t.id),
    foreignKey({
      name: 'pms_outlets_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }),
  ],
);

/** How a table is drawn on the floor plan. */
export const TABLE_KINDS = ['square', 'round', 'rectangle'] as const;

/**
 * What else a floor plan shows: walls inside the room, doors and windows, furniture and
 * service points, coloured zones and text. None of them seats guests.
 */
export const FIXTURE_KINDS = [
  'wall',
  'door',
  'window',
  'bar',
  'kitchen',
  'stage',
  'sofa',
  'plant',
  'pillar',
  'restroom',
  'cashier',
  'stairs',
  'zone',
  'text',
] as const;

/** A zone's or a fixture's colour, one of the theme's. */
export const FIXTURE_TONES = [
  'neutral',
  'info',
  'success',
  'warning',
  'destructive',
  'primary',
] as const;

/** Room sizes and positions on a floor plan are whole grid units, at most this many. */
export const PLAN_UNITS = 200;

/** One fixture on a hall's floor plan; `id` keeps it apart from the others while it is drawn. */
export const Fixture = z.object({
  id: z.string().min(1).max(40),
  kind: z.enum(FIXTURE_KINDS),
  x: z.int().min(0).max(PLAN_UNITS),
  y: z.int().min(0).max(PLAN_UNITS),
  width: z.int().min(1).max(PLAN_UNITS),
  height: z.int().min(1).max(PLAN_UNITS),
  rotation: z.int().min(0).max(359),
  label: z.string().trim().max(60),
  tone: z.enum(FIXTURE_TONES),
});

export type Fixture = z.infer<typeof Fixture>;

/**
 * A room of an outlet, drawn from above. Sizes are grid units, the floor plan's squares: a
 * 40 × 24 plan holds tables 4 units wide. `outline` is the room's walls, corner by corner, within
 * the plan. `version` counts the plan's saves, so a save made from an older plan is refused. A
 * hall is turned off, never deleted: its tables' checks keep their place.
 */
export const outletHalls = table(
  'outlet_halls',
  {
    ...base(),
    outletId: text().notNull(),
    name: text().notNull(),
    translations: translations<NamedTexts>(),
    width: integer().notNull(),
    depth: integer().notNull(),
    outline: jsonb().$type<Point[]>().notNull(),
    /** Doors, walls, furniture, zones and text, drawn under the tables. */
    fixtures: jsonb().$type<Fixture[]>().notNull().default([]),
    /** Guests book the whole room, as a VIP or private room. */
    bookable: boolean().notNull().default(false),
    version: integer().notNull().default(0),
    sort: integer().notNull().default(0),
    active: boolean().notNull().default(true),
  },
  (t) => [
    index('pms_outlet_halls_org_outlet_idx').on(t.orgId, t.outletId, t.sort),
    unique('pms_outlet_halls_org_id_key').on(t.orgId, t.id),
    foreignKey({
      name: 'pms_outlet_halls_outlet_fk',
      columns: [t.orgId, t.outletId],
      foreignColumns: [outlets.orgId, outlets.id],
    }),
  ],
);

/**
 * A table on a hall's floor plan: its top-left corner, size and turn in grid units and degrees.
 * Its id is what its QR code carries. A removed table is turned off: its checks keep its name.
 * Names are the outlet's, one table to a name.
 */
export const outletTables = table(
  'outlet_tables',
  {
    ...base(),
    outletId: text().notNull(),
    hallId: text().notNull(),
    name: text().notNull(),
    kind: text({ enum: TABLE_KINDS }).notNull().default('square'),
    seats: integer().notNull().default(4),
    x: integer().notNull(),
    y: integer().notNull(),
    width: integer().notNull(),
    height: integer().notNull(),
    rotation: integer().notNull().default(0),
    active: boolean().notNull().default(true),
  },
  (t) => [
    index('pms_outlet_tables_org_hall_idx').on(t.orgId, t.hallId),
    uniqueIndex('pms_outlet_tables_org_outlet_name_key')
      .on(t.orgId, t.outletId, t.name)
      .where(sql`${t.active}`),
    unique('pms_outlet_tables_org_id_key').on(t.orgId, t.id),
    foreignKey({
      name: 'pms_outlet_tables_outlet_fk',
      columns: [t.orgId, t.outletId],
      foreignColumns: [outlets.orgId, outlets.id],
    }),
    foreignKey({
      name: 'pms_outlet_tables_hall_fk',
      columns: [t.orgId, t.hallId],
      foreignColumns: [outletHalls.orgId, outletHalls.id],
    }),
  ],
);

export const DIETARY_TAGS = ['vegetarian', 'vegan', 'spicy', 'gluten_free', 'nuts'] as const;

/**
 * An outlet's menu line: one core product at the outlet's price, in its property's currency. The
 * name, description, category and main image are copies of the product's, so the point of sale
 * lays the menu out without asking erxes. How long it takes and its dietary tags are the dish's,
 * the same on each line of the product at the property's outlets.
 */
export const outletItems = table(
  'outlet_items',
  {
    ...base(),
    outletId: text().notNull(),
    productId: text().notNull(),
    name: text().notNull(),
    description: text().notNull().default(''),
    translations: translations<DescribedTexts>(),
    categoryId: text(),
    imageId: text(),
    prepMinutes: integer(),
    dietary: text({ enum: DIETARY_TAGS }).array().notNull().default([]),
    price: money().notNull(),
    /** The product is goods in erxes (`kind`), so selling it takes the outlet's stock. */
    goods: boolean().notNull().default(false),
    active: boolean().notNull().default(true),
    syncedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('pms_outlet_items_org_outlet_product_key').on(t.orgId, t.outletId, t.productId),
    index('pms_outlet_items_org_product_idx').on(t.orgId, t.productId),
    unique('pms_outlet_items_org_id_key').on(t.orgId, t.id),
    foreignKey({
      name: 'pms_outlet_items_outlet_fk',
      columns: [t.orgId, t.outletId],
      foreignColumns: [outlets.orgId, outlets.id],
    }),
  ],
);
