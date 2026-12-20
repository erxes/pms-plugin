import { z } from 'zod';
import { AUDIT_ACTIONS, AUDIT_ORIGINS, AUDITED_RECORDS } from '../rules/records.ts';

/** One changed field: what it held before and after. A created record has no `from`, a deleted no `to`. */
const FieldChange = z.object({ from: z.unknown().optional(), to: z.unknown().optional() });

/** One change to a record, as the database wrote it beside the change. */
export const AuditEntry = z.object({
  id: z.string(),
  propertyId: z.string().nullable(),
  recordType: z.enum(AUDITED_RECORDS),
  recordId: z.string(),
  /** What people call the record, such as a reservation's or room's number; null when it has no name. */
  recordName: z.string().nullable(),
  action: z.enum(AUDIT_ACTIONS),
  actorId: z.string().nullable(),
  /** The procedure, job or event that made the change, or `database`. */
  source: z.string().nullable(),
  /** Who or what made it, grouped from `source` (`rules/records.ts`). */
  origin: z.enum(AUDIT_ORIGINS),
  changes: z.record(z.string(), FieldChange),
  createdAt: z.date(),
});

export type AuditEntry = z.infer<typeof AuditEntry>;
