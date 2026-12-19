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
