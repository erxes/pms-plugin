import { BOOKING_FIELDS } from './bookings.ts';
import { MONEY_FIELDS } from './money.ts';
import { SETUP_FIELDS } from './setup.ts';
import type { AuditedRecord, RecordFields } from './types.ts';

/** Every audited record's columns, so the audit log names each change in Mongolian. */
export const AUDIT_FIELDS: Readonly<Record<AuditedRecord, RecordFields>> = {
  ...SETUP_FIELDS,
  ...BOOKING_FIELDS,
  ...MONEY_FIELDS,
};
