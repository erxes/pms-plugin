import { sql } from 'drizzle-orm';
import { boolean, check, foreignKey, index, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { base, table } from '../table.ts';
import { properties } from './property.ts';

export const WEBSITE_GROUPS = ['catalog', 'availability', 'booking'] as const;

/** What core's Settings › Portals calls the hotel's website until staff name it. */
export const WEBSITE_NAME = 'Hotel website';

/**
 * A property's website: what its server may do through the website API, and where its guests
 * sign in. The row is a portal in core (`portalId`): guests sign in to it, from its `origins`,
 * and its server calls with a token core gives for the portal's key.
 */
export const websiteAccess = table(
  'website_access',
  {
    ...base(),
    enabled: boolean().notNull().default(false),
    access: text({ enum: WEBSITE_GROUPS }).array().notNull().default([]),
    // A legacy row that served several properties is kept disabled with no property.
    propertyId: text(),
    propertyIds: text().array().notNull().default([]),
    domain: text().notNull().default(''),
    name: text().notNull().default(WEBSITE_NAME),
    origins: text().array().notNull().default([]),
    portalId: text(),
    /** The website shares a portal made in Settings › Portals (`portals.attach`); core owns its origins. */
    portalShared: boolean().notNull().default(false),
  },
  (t) => [
    uniqueIndex('pms_website_access_org_property_key').on(t.orgId, t.propertyId),
    uniqueIndex('pms_website_access_org_portal_key').on(t.orgId, t.portalId),
    foreignKey({
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
      name: 'pms_website_access_property_fkey',
    }),
    check(
      'pms_website_access_enabled_property_check',
      sql`NOT ${t.enabled} OR ${t.propertyId} IS NOT NULL`,
    ),
  ],
);

/**
 * A reservation a website made. The guest finds it again with the booking code (kept
 * only as a hash) and the email typed when booking, never with the counting number alone.
 * `customerId` is the guest signed in when booking: only they see it under `/portal/v1/me`.
 */
export const websiteBookings = table(
  'website_bookings',
  {
    ...base(),
    reservationId: text().notNull(),
    codeHash: text().notNull(),
    email: text().notNull(),
    customerId: text(),
  },
  (t) => [
    uniqueIndex('pms_website_bookings_org_reservation_key').on(t.orgId, t.reservationId),
    uniqueIndex('pms_website_bookings_org_code_key').on(t.orgId, t.codeHash),
    index('pms_website_bookings_org_customer_idx').on(t.orgId, t.customerId),
  ],
);
