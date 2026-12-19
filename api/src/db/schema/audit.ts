import { index, jsonb, text } from 'drizzle-orm/pg-core';
import { AUDIT_ACTIONS, AUDITED_RECORDS } from '#/modules/audit/rules/records.ts';
import { base, table } from '../table.ts';

/** One changed field: what it held before and after. A created record has no `from`, a deleted no `to`. */
export interface FieldChange {
  from?: unknown;
  to?: unknown;
}

/**
 * Every change to an audited record, written by a trigger in the transaction that made it, so no
 * code path can skip it. Rows are append-only: triggers refuse to update, delete or truncate them.
 * `actorId` is the member, or null for a job; `source` names the procedure or job.
 */
export const auditLog = table(
  'audit_log',
  {
    ...base(),
    propertyId: text(),
    recordType: text({ enum: AUDITED_RECORDS }).notNull(),
    recordId: text().notNull(),
    action: text({ enum: AUDIT_ACTIONS }).notNull(),
    actorId: text(),
    source: text(),
    changes: jsonb().$type<Record<string, FieldChange>>().notNull(),
  },
  (t) => [
    index('pms_audit_log_org_property_created_idx').on(t.orgId, t.propertyId, t.createdAt, t.id),
    index('pms_audit_log_org_record_idx').on(t.orgId, t.recordType, t.recordId),
    index('pms_audit_log_org_actor_idx').on(t.orgId, t.actorId, t.createdAt),
  ],
);
