import { foreignKey, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { base, table } from '../table.ts';
import { properties, rooms } from './property.ts';

/** How a room is drawn on the site plan: a house from above, or a round ger. */
export const HOUSE_KINDS = ['house', 'ger'] as const;

/** What else stands on the land. None of it is a room. */
export const LANDMARK_KINDS = [
  'building',
  'gate',
  'parking',
  'campfire',
  'trees',
  'water',
  'road',
  'area',
  'text',
] as const;

/** A site plan's sizes and positions are whole grid units, at most this many. */
export const SITE_UNITS = 200;

/** One landmark on a site plan; `id` keeps it apart from the others while it is drawn. */
export const Landmark = z.object({
  id: z.string().min(1).max(40),
  kind: z.enum(LANDMARK_KINDS),
  x: z.int().min(0).max(SITE_UNITS),
  y: z.int().min(0).max(SITE_UNITS),
  width: z.int().min(1).max(SITE_UNITS),
  height: z.int().min(1).max(SITE_UNITS),
  rotation: z.int().min(0).max(359),
  label: z.string().trim().max(60),
});

export type Landmark = z.infer<typeof Landmark>;

/**
 * A property's land seen from above, one plan to a property. `version` counts its saves, so a
 * save made from an older plan is refused.
 */
export const sitePlans = table(
  'site_plans',
  {
    ...base(),
    propertyId: text().notNull(),
    width: integer().notNull(),
    depth: integer().notNull(),
    landmarks: jsonb().$type<Landmark[]>().notNull(),
    version: integer().notNull(),
  },
  (t) => [
    unique('pms_site_plans_org_property_key').on(t.orgId, t.propertyId),
    foreignKey({
      name: 'pms_site_plans_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }),
  ],
);

/**
 * Where a room stands on its property's site plan: its top-left corner, size and turn in grid
 * units and degrees. It goes with a deleted room; an archived room is off the plan.
 */
export const roomPlaces = table(
  'room_places',
  {
    ...base(),
    roomId: text().notNull(),
    kind: text({ enum: HOUSE_KINDS }).notNull(),
    x: integer().notNull(),
    y: integer().notNull(),
    width: integer().notNull(),
    height: integer().notNull(),
    rotation: integer().notNull(),
  },
  (t) => [
    unique('pms_room_places_org_room_key').on(t.orgId, t.roomId),
    foreignKey({
      name: 'pms_room_places_room_fk',
      columns: [t.orgId, t.roomId],
      foreignColumns: [rooms.orgId, rooms.id],
    }).onDelete('cascade'),
  ],
);
