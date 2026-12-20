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

/** A row named by its own `column`, or by the name of the row its `via` column points at. */
type RowName = { table: string; column: string } | { table: string; via: string; parent: RowName };

/** What names an entry's record: its row, the rows it points at joined, or its property. */
type EntryName = RowName | { parts: RowName[] } | { property: RowName };

const own = (table: string, column: string): RowName => ({ table, column });

const via = (table: string, column: string, parent: RowName): RowName => ({
  table,
  via: column,
  parent,
});

const reservation = own('pms_reservations', 'number');
const folio = own('pms_folios', 'number');
const ratePlan = own('pms_rate_plans', 'name');
const roomType = own('pms_room_types', 'name');
const drawer = own('pms_cash_drawers', 'name');

const NAMES: Partial<Record<(typeof AUDITED_RECORDS)[number], EntryName>> = {
  property: own('pms_properties', 'name'),
  property_settings: { property: own('pms_properties', 'name') },
  room_type: roomType,
  room: own('pms_rooms', 'number'),
  rate_plan: ratePlan,
  rate: {
    parts: [via('pms_rates', 'rate_plan_id', ratePlan), via('pms_rates', 'room_type_id', roomType)],
  },
  restriction: {
    parts: [
      via('pms_rate_restrictions', 'rate_plan_id', ratePlan),
      via('pms_rate_restrictions', 'room_type_id', roomType),
    ],
  },
  reservation,
  reservation_guest: via('pms_reservation_guests', 'reservation_id', reservation),
  stay: via('pms_stays', 'reservation_id', reservation),
  folio,
  charge: via('pms_folio_items', 'folio_id', folio),
  payment: via('pms_folio_payments', 'folio_id', folio),
  channel_booking: own('pms_channel_bookings', 'ota_reference'),
  day_close: own('pms_day_closes', 'day'),
  approval: own('pms_approvals', 'label'),
  check: own('pms_checks', 'number'),
  check_line: via('pms_check_lines', 'check_id', own('pms_checks', 'number')),
  cash_drawer: drawer,
  shift: via('pms_drawer_shifts', 'drawer_id', drawer),
  drawer_movement: via(
    'pms_drawer_movements',
    'shift_id',
    via('pms_drawer_shifts', 'drawer_id', drawer),
  ),
};

const kept = (column: string, side: 'from' | 'to') =>
  sql`${auditLog.changes} -> ${column}::text ->> ${side}::text`;

/**
 * The id the entry kept, as its own subquery. Row-level security keeps `->>` out of an index
 * condition, so a lookup by the bare expression would scan the table for every entry.
 */
const keptId = (column: string, side: 'from' | 'to') => sql`(select ${kept(column, side)})`;

/**
 * The name of the `name` row with id `id`. Each step compares a primary key with a plain value or
 * one subquery, so every table is reached by its index.
 */
const rowName = (name: RowName, id: SQLWrapper): SQL =>
  'column' in name
    ? sql`(select ${sql.identifier(name.column)}::text from ${sql.identifier(name.table)} where id = ${id})`
    : rowName(
        name.parent,
        sql`(select ${sql.identifier(name.via)} from ${sql.identifier(name.table)} where id = ${id})`,
      );

/** The record's name, or, once it is deleted, the name the entry kept before or after. */
const recordNameOf = (name: RowName): SQL =>
  'column' in name
    ? sql`coalesce(${rowName(name, auditLog.recordId)}, ${kept(name.column, 'from')}, ${kept(name.column, 'to')})`
    : sql`coalesce(
        ${rowName(name, auditLog.recordId)},
        ${rowName(name.parent, keptId(name.via, 'from'))},
        ${rowName(name.parent, keptId(name.via, 'to'))}
      )`;

const entryName = (name: EntryName): SQL => {
  if ('parts' in name) {
    return sql`nullif(concat_ws(' · ', ${sql.join(name.parts.map(recordNameOf), sql`, `)}), '')`;
  }

  return 'property' in name ? rowName(name.property, auditLog.propertyId) : recordNameOf(name);
};

/** The ids of the `name` rows whose name matches `pattern`, read once per query. */
const matchingIds = (name: RowName, pattern: string): SQL =>
  'column' in name
    ? sql`select id from ${sql.identifier(name.table)} where ${sql.identifier(name.column)}::text ilike ${pattern}`
    : sql`select id from ${sql.identifier(name.table)} where ${sql.identifier(name.via)} in (${matchingIds(name.parent, pattern)})`;

const recordMatches = (name: RowName, pattern: string): SQL =>
  'column' in name
    ? sql`(${auditLog.recordId} in (${matchingIds(name, pattern)})
        or ${kept(name.column, 'from')} ilike ${pattern}
        or ${kept(name.column, 'to')} ilike ${pattern})`
    : sql`(${auditLog.recordId} in (${matchingIds(name, pattern)})
        or ${kept(name.via, 'from')} in (${matchingIds(name.parent, pattern)})
        or ${kept(name.via, 'to')} in (${matchingIds(name.parent, pattern)}))`;

const entryMatches = (name: EntryName, pattern: string): SQL => {
  if ('parts' in name) {
    return sql`(${sql.join(
      name.parts.map((part) => recordMatches(part, pattern)),
      sql` or `,
    )})`;
  }

  return 'property' in name
    ? sql`${auditLog.propertyId} in (${matchingIds(name.property, pattern)})`
    : recordMatches(name, pattern);
};

const byType = (describe: (name: EntryName) => SQL, otherwise: SQL) =>
  sql`case ${auditLog.recordType}
  ${sql.join(
    Object.entries(NAMES).map(([type, name]) => sql`when ${type} then ${describe(name)}`),
    sql` `,
  )}
  else ${otherwise} end`;

/**
 * What people call the record: a reservation, folio or check by its number, a room by its
 * number, a rate by its plan and room type, a stay or guest by its reservation, a charge or
 * payment by its folio. Once the record is deleted, the entry's own before or after names it
 * where it kept one. Access grants have none: the member shows in the change itself.
 */
export const recordName = sql<string | null>`${byType(entryName, sql`null`)}`;

/**
 * Entries whose record name matches `pattern`. The matching records are found once per query
 * and each entry is checked against them, so a search reads no record per entry; a rate or
 * restriction matches by its plan or its room type.
 */
export const recordNameLike = (pattern: string) =>
  byType((name) => entryMatches(name, pattern), sql`false`);
