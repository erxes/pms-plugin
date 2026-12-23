import { sql } from 'drizzle-orm';
import {
  boolean,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { base, money, table } from '../table.ts';
import { FOLIO_PAYMENT_METHODS } from './folios.ts';
import { properties } from './property.ts';

/** What the night audit checks at the end of a day, in the order it shows them. */
export const CHECK_KINDS = [
  'open_shifts',
  'pending_departures',
  'pending_arrivals',
  'missing_postings',
  'pending_payments',
  'unsettled_folios',
  'receipt_errors',
  'open_checks',
] as const;

export const CheckItem = z.object({
  record: z.enum(['shift', 'reservation', 'folio', 'check']),
  id: z.string(),
  label: z.string(),
  /** The guest a reservation or folio is for, when it names one. */
  guest: z.string().nullable(),
  /** The room a reservation is in, when it has one. */
  room: z.string().nullable(),
  /** When a restaurant check was opened, to tell how long it has stood open. */
  since: z.iso.datetime().nullable().default(null),
  /** The stay's dates, for a reservation or a folio of one, to tell a late arrival or departure. */
  checkIn: z.iso.date().nullable().default(null),
  checkOut: z.iso.date().nullable().default(null),
});

export type CheckItem = z.infer<typeof CheckItem>;

export const AuditCheck = z.object({
  kind: z.enum(CHECK_KINDS),
  /** It stops the close until it is cleared; the others are exceptions to acknowledge. */
  blocks: z.boolean(),
  count: z.int(),
  items: z.array(CheckItem),
});

export type AuditCheck = z.infer<typeof AuditCheck>;

/** A day's money checked against its source, in the property's minor units. */
export const Reconciliation = z.object({
  /** Room nights of the guests in house: what their rates say against what was posted. */
  rooms: z.object({ nights: z.int(), expected: z.int(), posted: z.int() }),
  /**
   * Restaurant checks closed in the day: what they posted to guests' rooms, what they billed on
   * their own folios, and what those folios were paid.
   */
  restaurant: z.object({ checks: z.int(), toRooms: z.int(), billed: z.int(), paid: z.int() }),
  /** Payments taken in the day per method, and the part taken on a cash shift. */
  payments: z.array(
    z.object({ method: z.enum(FOLIO_PAYMENT_METHODS), recorded: z.int(), onShifts: z.int() }),
  ),
  /** Cash shifts closed in the day: the cash their drawers should hold and what was counted. */
  cash: z.object({ shifts: z.int(), expected: z.int(), counted: z.int() }),
});

export type Reconciliation = z.infer<typeof Reconciliation>;

export const EXCEPTION_KINDS = [
  'pending_payments',
  'unsettled_folios',
  'receipt_errors',
  'open_checks',
  'room_revenue',
  'restaurant_unpaid',
  'cash_count',
  'cash_outside_shifts',
] as const;

/**
 * What the member acknowledges before closing: a check that only warns (`count` records) or a
 * difference the reconciliation found (`amount`, posted or counted less expected).
 */
export const DayException = z.object({
  kind: z.enum(EXCEPTION_KINDS),
  count: z.int().nullable(),
  amount: z.int().nullable(),
});

export type DayException = z.infer<typeof DayException>;

/**
 * One close of a property's business day: its figures as they stood when it closed, the
 * exceptions the member acknowledged, the reconciliation, and who closed it (null: the hourly
 * job). A closed day's charges can no longer be voided or back-dated; a correction posts on a
 * later day. Reopening keeps the row, stamped with who asked, who approved and why, and the next
 * close of that day adds a new one.
 */
export const dayCloses = table(
  'day_closes',
  {
    ...base(),
    propertyId: text().notNull(),
    day: date({ mode: 'string' }).notNull(),
    rooms: integer().notNull(),
    sold: integer().notNull(),
    /** Of `sold`, the nights guests stayed past their check-out day, which have no rate. */
    overstays: integer().notNull().default(0),
    roomRevenue: money().notNull(),
    revenue: money().notNull(),
    paid: money().notNull(),
    arrivals: integer().notNull(),
    departures: integer().notNull(),
    noShows: integer().notNull(),
    exceptions: jsonb().$type<DayException[]>().notNull().default([]),
    /** Null for a close made before the night audit reconciled. */
    reconciliation: jsonb().$type<Reconciliation>(),
    closedBy: text(),
    reopenedAt: timestamp({ withTimezone: true }),
    reopenedBy: text(),
    reopenApprovedBy: text(),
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

/**
 * Each try to close a day, by a member or by the hourly job (`attemptedBy` null), and how it
 * went: closed, or refused with the checks that stopped it.
 */
export const dayCloseAttempts = table(
  'day_close_attempts',
  {
    ...base(),
    propertyId: text().notNull(),
    day: date({ mode: 'string' }).notNull(),
    attemptedBy: text(),
    closed: boolean().notNull(),
    reasons: jsonb().$type<AuditCheck[]>().notNull().default([]),
  },
  (t) => [
    index('pms_day_close_attempts_org_property_day_idx').on(
      t.orgId,
      t.propertyId,
      t.day,
      t.createdAt.desc(),
    ),
    foreignKey({
      name: 'pms_day_close_attempts_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }).onDelete('cascade'),
  ],
);
