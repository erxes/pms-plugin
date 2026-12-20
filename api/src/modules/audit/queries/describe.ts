import { type SQL, type SQLWrapper, sql } from 'drizzle-orm';
import { auditLog } from '#/db/schema/audit.ts';
import type { AUDIT_ORIGINS, AUDITED_RECORDS } from '../rules/records.ts';

const source = auditLog.source;

/**
 * The entry's origin, grouped from its source: procedure paths are staff, `portal.*` the
 * website, the channel jobs OTA bookings, `job.day_close` the night audit, `core.payment.*`
 * an online payment and the rest of `core.*` core's other events.
 */
export const origin = sql<(typeof AUDIT_ORIGINS)[number]>`case
  when ${source} like 'portal.%' then 'website'
  when ${source} in ('job.channel_booking', 'job.channel_reconcile') then 'channel'
  when ${source} = 'job.day_close' then 'night_audit'
  when ${source} like 'job.%' then 'automation'
  when ${source} like 'core.payment.%' then 'payment'
  when ${source} like 'core.%' then 'core'
  when ${source} is null or ${source} = 'database' then 'database'
  else 'staff' end`;

/** A column of the record itself, or the value the entry kept once the record is deleted. */
const own = (table: string, column: string) =>
  sql`coalesce(
    (select ${sql.identifier(column)}::text from ${sql.identifier(table)} where id = ${auditLog.recordId}),
    ${auditLog.changes} -> ${column}::text ->> 'from',
    ${auditLog.changes} -> ${column}::text ->> 'to'
  )`;

/** A column of the row with id `id`, such as the reservation a stay belongs to. */
const of = (table: string, column: string, id: SQLWrapper) =>
  sql`(select ${sql.identifier(column)}::text from ${sql.identifier(table)} where id = ${id})`;

const reservationNumber = (table: string) =>
  of('pms_reservations', 'number', own(table, 'reservation_id'));

const folioNumber = (table: string) => of('pms_folios', 'number', own(table, 'folio_id'));

const joined = (...parts: SQL[]) => sql`nullif(concat_ws(' · ', ${sql.join(parts, sql`, `)}), '')`;

const NAMES: Partial<Record<(typeof AUDITED_RECORDS)[number], SQL>> = {
  property: own('pms_properties', 'name'),
  property_settings: of('pms_properties', 'name', auditLog.propertyId),
  room_type: own('pms_room_types', 'name'),
  room: own('pms_rooms', 'number'),
  rate_plan: own('pms_rate_plans', 'name'),
  rate: joined(
    of('pms_rate_plans', 'name', own('pms_rates', 'rate_plan_id')),
    of('pms_room_types', 'name', own('pms_rates', 'room_type_id')),
  ),
  restriction: joined(
    of('pms_rate_plans', 'name', own('pms_rate_restrictions', 'rate_plan_id')),
    of('pms_room_types', 'name', own('pms_rate_restrictions', 'room_type_id')),
  ),
  reservation: own('pms_reservations', 'number'),
  reservation_guest: reservationNumber('pms_reservation_guests'),
  stay: reservationNumber('pms_stays'),
  folio: own('pms_folios', 'number'),
  charge: folioNumber('pms_folio_items'),
  payment: folioNumber('pms_folio_payments'),
  channel_booking: own('pms_channel_bookings', 'ota_reference'),
  day_close: own('pms_day_closes', 'day'),
  approval: own('pms_approvals', 'label'),
  check: own('pms_checks', 'number'),
  check_line: of('pms_checks', 'number', own('pms_check_lines', 'check_id')),
  cash_drawer: own('pms_cash_drawers', 'name'),
  shift: of('pms_cash_drawers', 'name', own('pms_drawer_shifts', 'drawer_id')),
  drawer_movement: of(
    'pms_cash_drawers',
    'name',
    of('pms_drawer_shifts', 'drawer_id', own('pms_drawer_movements', 'shift_id')),
  ),
};

/**
 * What people call the record: a reservation, folio or check by its number, a room by its
 * number, a rate by its plan and room type, a stay or guest by its reservation, a charge or
 * payment by its folio. Once the record is deleted, the entry's own before or after names it
 * where it kept one. Access grants have none: the member shows in the change itself.
 */
export const recordName = sql<string | null>`case ${auditLog.recordType}
  ${sql.join(
    Object.entries(NAMES).map(([type, name]) => sql`when ${type} then ${name}`),
    sql` `,
  )}
  end`;
