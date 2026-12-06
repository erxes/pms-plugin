import type { ConditionGroup, ConditionRule } from '@erxes/core-contract';
import type { PluginMember } from '@erxes/plugin-sdk';
import {
  compileColumn,
  compileFilter,
  compileGroup,
  invalidFilter,
  type FilterFields,
} from '@erxes/plugin-sdk/filter';
import { and, eq, type SQL, sql } from 'drizzle-orm';
import { PERMISSIONS } from '#/core.ts';
import { customers } from '#/db/schema/customers.ts';
import { reservationGuests, reservations, stays } from '#/db/schema/reservations.ts';
import { archivedField } from '#/modules/listFilter.ts';
import { needs } from '#/orpc.ts';

const PERSONAL: FilterFields = {
  'subject.documentType': { expr: customers.documentType, type: 'text' },
  'subject.hasDocument': { expr: sql`btrim(${customers.documentNumber}) <> ''`, type: 'boolean' },
};

const BOOKED_BY = 'subject.bookedBy';

const PROFILE: FilterFields = {
  'subject.name': { expr: customers.name, type: 'text' },
  'subject.phone': { expr: customers.phone, type: 'text' },
  'subject.email': { expr: customers.email, type: 'text' },
  'subject.nationality': { expr: customers.nationality, type: 'text' },
  'subject.preferences': { expr: customers.preferences, type: 'text' },
  'subject.notes': {
    // Every note on the guest, one per line, so a text rule matches any of them.
    expr: sql`coalesce((
      select string_agg(n.body, E'\n' order by n.created_at) from pms_notes n
      where n.subject_type = 'guest' and n.subject_id = ${customers.customerId}
    ), '')`,
    type: 'text',
  },
  'subject.createdAt': { expr: customers.createdAt, type: 'date' },
  'subject.updatedAt': { expr: customers.updatedAt, type: 'date' },
  ...PERSONAL,
  [BOOKED_BY]: {
    type: 'select',
    array: true,
    expr: sql`array(
      select distinct case when bookings.company_id is null then 'individual' else 'company' end
      from (
        select company_id from pms_reservations where customer_id = ${customers.customerId}
        union all
        select r.company_id from pms_reservation_guests g
        join pms_reservations r on r.id = g.reservation_id
        where g.customer_id = ${customers.customerId}
      ) bookings
    )`,
  },
};

const PROPERTY: FilterFields = {
  'subject.propertyId': { expr: reservations.propertyId, type: 'select' },
  'subject.roomTypeId': { expr: reservations.roomTypeId, type: 'select' },
};

const BOOKINGS: FilterFields = {
  ...PROPERTY,
  'subject.number': { expr: reservations.number, type: 'text' },
  'subject.status': { expr: reservations.status, type: 'select' },
  'subject.channel': { expr: reservations.channel, type: 'select' },
  'subject.groupName': { expr: reservations.groupName, type: 'text' },
  'subject.externalReference': { expr: reservations.externalReference, type: 'text' },
  'subject.checkIn': { expr: reservations.checkIn, type: 'date', dateOnly: true },
  'subject.checkOut': { expr: reservations.checkOut, type: 'date', dateOnly: true },
  'subject.nights': {
    expr: sql`(${reservations.checkOut} - ${reservations.checkIn})`,
    type: 'number',
  },
  'subject.createdAt': { expr: reservations.createdAt, type: 'date' },
  ...archivedField(reservations.archivedAt),
};

const STAYS: FilterFields = {
  ...PROPERTY,
  'subject.status': { expr: stays.status, type: 'select' },
  'subject.checkedInAt': { expr: stays.checkedInAt, type: 'date' },
  'subject.checkedOutAt': { expr: stays.checkedOutAt, type: 'date' },
};

interface HistoryMeasure {
  type: 'number' | 'date';
  aggregate: SQL;
  source: 'reservations' | 'stays';
}

const HISTORY = new Map<string, HistoryMeasure>([
  [
    'subject.related.pms.reservations.count',
    { type: 'number', aggregate: sql`count(*)`, source: 'reservations' },
  ],
  [
    'subject.related.pms.reservations.max.createdAt',
    { type: 'date', aggregate: sql`max(${reservations.createdAt})`, source: 'reservations' },
  ],
  [
    'subject.related.pms.stays.count',
    { type: 'number', aggregate: sql`count(*)`, source: 'stays' },
  ],
  [
    'subject.related.pms.stays.max.checkedInAt',
    { type: 'date', aggregate: sql`max(${stays.checkedInAt})`, source: 'stays' },
  ],
]);

const historyValue = (rule: ConditionRule, measure: HistoryMeasure) => {
  const isStay = measure.source === 'stays';

  const from = isStay
    ? sql`${reservationGuests}
        join ${stays} on ${stays.reservationId} = ${reservationGuests.reservationId}
        join ${reservations} on ${reservations.id} = ${stays.reservationId}`
    : sql`${reservations}`;

  const guestId = isStay ? reservationGuests.customerId : reservations.customerId;

  const where = and(
    eq(guestId, customers.customerId),
    compileFilter(isStay ? STAYS : BOOKINGS, rule.where),
  );

  if (rule.op === 'exists' || rule.op === 'not_exists') {
    return sql`(select 1 from ${from} where ${where} limit 1)`;
  }

  return sql`(select ${measure.aggregate} from ${from} where ${where})`;
};

export const filterGuests = (filter: ConditionGroup | undefined, member: PluginMember) => {
  if (!filter) return undefined;

  return compileGroup(filter, (rule) => {
    const measure = HISTORY.get(rule.path);

    if (measure || rule.path === BOOKED_BY) {
      needs(member, PERMISSIONS.reservationView, 'filter guests by their booking history');
    }

    if (measure) {
      return compileColumn(
        { type: measure.type, expr: historyValue(rule, measure) },
        rule.path,
        rule,
      );
    }

    if (Object.hasOwn(PERSONAL, rule.path)) {
      needs(member, PERMISSIONS.guestPersonal, 'filter guests by their identity documents');
    }

    const field = PROFILE[rule.path];

    if (!Object.hasOwn(PROFILE, rule.path) || !field)
      throw invalidFilter(`Unknown field: ${rule.path}`);

    if (rule.where) throw invalidFilter(`“${rule.path}” has no related records to narrow`);

    return compileColumn(field, rule.path, rule, { me: member.userId });
  });
};
