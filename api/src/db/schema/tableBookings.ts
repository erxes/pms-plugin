import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';
import { base, table } from '../table.ts';
import { properties } from './property.ts';
import { reservations } from './reservations.ts';
import { outletHalls, outlets } from './restaurant.ts';
import { checks } from './checks.ts';

/**
 * A table booking waits for staff to confirm it (`requested`, from the website), is `booked`, then
 * `seated` when the guests arrive, which opens their check, and `completed` when it closes. It can
 * be `cancelled` or end as a `no_show`.
 */
export const TABLE_BOOKING_STATUSES = [
  'requested',
  'booked',
  'seated',
  'completed',
  'cancelled',
  'no_show',
] as const;

/** Who made a booking: staff, or a guest on the website. */
export const TABLE_BOOKING_SOURCES = ['staff', 'website'] as const;

/**
 * Tables of one hall, or the whole hall, held for a party from `startsAt` to `endsAt`. A guest
 * staying at the property can be named by their reservation. Seating the party opens `checkId`.
 */
export const tableBookings = table(
  'table_bookings',
  {
    ...base(),
    propertyId: text().notNull(),
    outletId: text().notNull(),
    hallId: text().notNull(),
    tableIds: text().array().notNull().default([]),
    wholeHall: boolean().notNull().default(false),
    status: text({ enum: TABLE_BOOKING_STATUSES }).notNull(),
    source: text({ enum: TABLE_BOOKING_SOURCES }).notNull(),
    guestName: text().notNull(),
    guestPhone: text().notNull(),
    guestEmail: text().notNull().default(''),
    partySize: integer().notNull(),
    startsAt: timestamp({ withTimezone: true }).notNull(),
    endsAt: timestamp({ withTimezone: true }).notNull(),
    note: text().notNull().default(''),
    reservationId: text(),
    checkId: text(),
    seatedAt: timestamp({ withTimezone: true }),
    completedAt: timestamp({ withTimezone: true }),
    cancelledAt: timestamp({ withTimezone: true }),
    createdBy: text(),
  },
  (t) => [
    index('pms_table_bookings_org_outlet_idx').on(t.orgId, t.outletId, t.startsAt),
    index('pms_table_bookings_org_hall_idx').on(t.orgId, t.hallId, t.startsAt),
    index('pms_table_bookings_org_check_idx').on(t.orgId, t.checkId),
    unique('pms_table_bookings_org_id_key').on(t.orgId, t.id),
    foreignKey({
      name: 'pms_table_bookings_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }),
    foreignKey({
      name: 'pms_table_bookings_outlet_fk',
      columns: [t.orgId, t.outletId],
      foreignColumns: [outlets.orgId, outlets.id],
    }),
    foreignKey({
      name: 'pms_table_bookings_hall_fk',
      columns: [t.orgId, t.hallId],
      foreignColumns: [outletHalls.orgId, outletHalls.id],
    }),
    foreignKey({
      name: 'pms_table_bookings_reservation_fk',
      columns: [t.orgId, t.reservationId],
      foreignColumns: [reservations.orgId, reservations.id],
    }),
    foreignKey({
      name: 'pms_table_bookings_check_fk',
      columns: [t.orgId, t.checkId],
      foreignColumns: [checks.orgId, checks.id],
    }),
    check(
      'pms_table_bookings_place_check',
      sql`${t.wholeHall} <> (cardinality(${t.tableIds}) > 0)`,
    ),
    check('pms_table_bookings_time_check', sql`${t.endsAt} > ${t.startsAt}`),
  ],
);
