import { sql } from 'drizzle-orm';
import { date, foreignKey, integer, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { base, money, table } from '../table.ts';
import { properties } from './property.ts';

/**
 * One close of a property's business day: its figures as they stood when it closed, and who
 * closed it (null: the hourly job). A closed day's charges can no longer be voided or
 * back-dated; a correction posts on a later day. Reopening keeps the row, stamped with who
 * reopened it and why, and the next close of that day adds a new one.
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
    closedBy: text(),
    reopenedAt: timestamp({ withTimezone: true }),
    reopenedBy: text(),
    reopenReason: text(),
  },
  (t) => [
    uniqueIndex('pms_day_closes_org_property_day_key')
      .on(t.orgId, t.propertyId, t.day)
      .where(sql`${t.reopenedAt} is null`),
    foreignKey({
      name: 'pms_day_closes_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }),
  ],
);
