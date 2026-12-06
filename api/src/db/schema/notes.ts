import { boolean, index, text } from 'drizzle-orm/pg-core';
import { base, table } from '../table.ts';

/** Every kind of record a note can be about. */
export const NOTE_SUBJECTS = [
  'reservation',
  'group',
  'guest',
  'room',
  'folio',
  'check',
  'service_order',
  'housekeeping_task',
  'maintenance_order',
  'table_booking',
  'channel_booking',
  'property',
  'room_type',
  'rate_plan',
  'rate_restriction',
  'pricing_rule',
  'channel',
  'outlet',
  'outlet_hall',
  'outlet_item',
  'service',
] as const;

/**
 * A staff note on any PMS record, named by `subjectType` and `subjectId` (the registry in
 * `modules/notes/services/subjects.ts`). The property is its subject's; null for a guest,
 * since guests belong to the whole organisation.
 */
export const notes = table(
  'notes',
  {
    ...base(),
    propertyId: text(),
    subjectType: text({ enum: NOTE_SUBJECTS }).notNull(),
    subjectId: text().notNull(),
    body: text().notNull(),
    important: boolean().notNull().default(false),
    createdBy: text(),
    updatedBy: text(),
  },
  (t) => [index('pms_notes_org_subject_idx').on(t.orgId, t.subjectType, t.subjectId)],
);
