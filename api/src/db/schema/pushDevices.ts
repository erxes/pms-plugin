import { index, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { base, table } from '../table.ts';

export const PUSH_PLATFORMS = ['android', 'ios'] as const;

export const PUSH_LOCALES = ['mn', 'en'] as const;

/**
 * A staff phone that takes push notices, named by its Expo push token. A phone has one holder:
 * the member who signed in on it last.
 */
export const pushDevices = table(
  'push_devices',
  {
    ...base(),
    userId: text().notNull(),
    token: text().notNull(),
    platform: text({ enum: PUSH_PLATFORMS }).notNull(),
    locale: text({ enum: PUSH_LOCALES }).notNull(),
    lastSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('pms_push_devices_org_token_key').on(t.orgId, t.token),
    index('pms_push_devices_org_user_idx').on(t.orgId, t.userId),
  ],
);
