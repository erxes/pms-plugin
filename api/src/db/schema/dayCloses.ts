import { date, foreignKey, integer, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { base, money, table } from '../table.ts';
import { properties } from './property.ts';

/**
 * One closed business day of a property: its figures as they stood when it closed. A closed
 * day's charges can no longer be voided or back-dated; a correction posts on a later day.
 */
export const dayCloses = table(
  'day_closes',
  {
    ...base(),
    propertyId: text().notNull(),
    day: date({ mode: 'string' }).notNull(),
    rooms: integer().notNull(),
    sold: integer().notNull(),
    roomRevenue: money().notNull(),
    revenue: money().notNull(),
    paid: money().notNull(),
    arrivals: integer().notNull(),
    departures: integer().notNull(),
    noShows: integer().notNull(),
  },
  (t) => [
    uniqueIndex('pms_day_closes_org_property_day_key').on(t.orgId, t.propertyId, t.day),
    foreignKey({
      name: 'pms_day_closes_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }),
  ],
);
