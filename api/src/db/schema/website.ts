import { boolean, text, uniqueIndex } from 'drizzle-orm/pg-core';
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
