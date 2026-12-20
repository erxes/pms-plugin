import { sql } from 'drizzle-orm';
import { check, foreignKey, index, uniqueIndex, jsonb, text, timestamp } from 'drizzle-orm/pg-core';
import { base, money, table } from '../table.ts';
import { properties } from './property.ts';

/**
 * What a member may ask another to approve: a refund, void, discount or rate cut lowers what a
 * guest owes or gets back; a day reopen unlocks a closed day's charges.
 */
export const APPROVAL_KINDS = [
  'refund',
  'void',
  'discount',
  'rate_override',
  'day_reopen',
] as const;

export const APPROVAL_STATUSES = ['pending', 'processing', 'approved', 'rejected'] as const;

/**
 * A refund, void, discount or rate cut above its property's `approvalLimit`, or a closed day's
 * reopen, kept until another member who may decide approves it, which does it, or rejects it.
 * `action` is the call it makes.
 */
export const approvals = table(
  'approvals',
  {
    ...base(),
    propertyId: text().notNull(),
    kind: text({ enum: APPROVAL_KINDS }).notNull(),
    /** The record it changes: the payment, charge, check, reservation or day close. */
    recordId: text().notNull(),
    /** What the list shows for that record, e.g. the folio and payment. */
    label: text().notNull(),
    /** What the guest owes less or gets back, in the currency's minor units; 0 for a reopen. */
    amount: money().notNull(),
    currency: text().notNull(),
    action: jsonb().$type<Record<string, unknown>>().notNull(),
    reason: text().notNull(),
    status: text({ enum: APPROVAL_STATUSES }).notNull().default('pending'),
    requestedBy: text().notNull(),
    requestId: text().notNull(),
    targetRevision: text(),
    decidedBy: text(),
    decidedAt: timestamp({ withTimezone: true }),
    decisionReason: text().notNull().default(''),
  },
  (t) => [
    uniqueIndex('pms_approvals_request_key').on(t.orgId, t.requestedBy, t.requestId),
    index('pms_approvals_org_property_idx').on(
      t.orgId,
      t.propertyId,
      t.status,
      t.createdAt.desc(),
      t.id.desc(),
    ),
    check(
      'pms_approvals_amount_check',
      sql`${t.amount} > 0 or (${t.kind} = 'day_reopen' and ${t.amount} = 0)`,
    ),
    foreignKey({
      name: 'pms_approvals_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }).onDelete('cascade'),
  ],
);
