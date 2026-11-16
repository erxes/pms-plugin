import { boolean, index, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { base, table } from '../table.ts';

export const WEBSITE_GROUPS = ['catalog', 'availability', 'booking'] as const;

/**
 * What a hotel's website may do with the organisation's key. The key names its
 * organisation (`sk_<org id>_<secret>`), so a request finds this row under
 * row-level security. Only a hash is kept, so a database leak gives no working key.
 */
export const websiteAccess = table(
  'website_access',
  {
    ...base(),
    enabled: boolean().notNull().default(false),
    keyHash: text(),
    keyPreview: text(),
    access: text({ enum: WEBSITE_GROUPS }).array().notNull().default([]),
    propertyIds: text().array().notNull().default([]),
  },
  (t) => [uniqueIndex('pms_website_access_org_key').on(t.orgId)],
);

/**
 * A reservation a website made. The guest finds it again with the booking code (kept
 * only as a hash) and the email typed when booking, never with the counting number alone.
 * `customerId` is the guest signed in when booking: only they see it under `/customer`.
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
