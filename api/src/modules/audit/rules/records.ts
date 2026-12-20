/**
 * What the audit log keeps, named as the migration's triggers name them. Plain constants with
 * no runtime imports, so the UI filters by the same records and actions the API accepts.
 */
export const AUDITED_RECORDS = [
  'property',
  'property_settings',
  'room_type',
  'room',
  'rate_plan',
  'rate',
  'restriction',
  'reservation',
  'reservation_guest',
  'stay',
  'folio',
  'charge',
  'payment',
  'channel_booking',
  'day_close',
  'approval',
  'check',
  'check_line',
  'cash_drawer',
  'shift',
  'drawer_movement',
  'member_property',
] as const;

export const AUDIT_ACTIONS = ['created', 'updated', 'deleted'] as const;

/**
 * Where a change came from, read off the source the database wrote beside it: a member's call
 * (app, scripts, staff app), the hotel's website, an OTA booking through the channel manager,
 * the night audit, another scheduled job, an online payment or another event from core, or a
 * write that named no source.
 */
export const AUDIT_ORIGINS = [
  'staff',
  'website',
  'channel',
  'night_audit',
  'automation',
  'payment',
  'core',
  'database',
] as const;
