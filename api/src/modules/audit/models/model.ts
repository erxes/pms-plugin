import { z } from 'zod';
import { AUDIT_ACTIONS, AUDITED_RECORDS } from '../rules/records.ts';

/** One changed field: what it held before and after. A created record has no `from`, a deleted no `to`. */
const FieldChange = z.object({ from: z.unknown().optional(), to: z.unknown().optional() });

/** One change to a record, as the database wrote it beside the change. */
export const AuditEntry = z.object({
  id: z.string(),
  propertyId: z.string().nullable(),
  recordType: z.enum(AUDITED_RECORDS),
  recordId: z.string(),
  action: z.enum(AUDIT_ACTIONS),
  actorId: z.string().nullable(),
  source: z.string().nullable(),
  changes: z.record(z.string(), FieldChange),
  createdAt: z.date(),
});

export type AuditEntry = z.infer<typeof AuditEntry>;
