import { text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { base, table } from '../table.ts';

/** Where MTO says the link stands (`docs/network.md` in MTO, `status`). */
export const MTO_STATUSES = ['issued', 'connected', 'disconnected'] as const;

/**
 * The organisation's link to MTO, the tourism association it is a member of: one row per
 * organisation. The connection code is sealed in core's vault; only its id is kept here.
 */
export const mtoLinks = table(
  'mto_links',
  {
    ...base(),
    secretId: text().notNull(),
    /** The member's name as MTO knows it. */
    memberName: text().notNull().default(''),
    status: text({ enum: MTO_STATUSES }).notNull().default('connected'),
    lastPushedAt: timestamp({ withTimezone: true }),
    /** The hash of the months MTO last took; a push with the same hash is skipped. */
    lastHash: text(),
    lastError: text(),
    connectedBy: text().notNull(),
  },
  (t) => [uniqueIndex('pms_mto_links_org_key').on(t.orgId)],
);
