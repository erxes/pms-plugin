import type { PluginMember } from '@erxes/plugin-sdk';
import { PERMISSIONS, type Permission } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { fail } from '#/lib/errors.ts';
import type { RecordKind } from '#/lib/records.ts';
import type { NoteSubject, SubjectType } from '../models/model.ts';
import { recordOf } from './records.ts';

const P = PERMISSIONS;

type Rights = { view: Permission; write: readonly [Permission, ...Permission[]] };

/** Who may read and write the notes of each kind of record: the rights that open and edit it. */
export const RIGHTS: Record<SubjectType, Rights> = {
  reservation: { view: P.reservationView, write: [P.reservationManage, P.stayManage] },
  group: { view: P.reservationView, write: [P.reservationManage] },
  guest: { view: P.guestView, write: [P.guestManage] },
  room: { view: P.view, write: [P.roomManage] },
  folio: { view: P.folioView, write: [P.folioCharge, P.paymentManage] },
  check: { view: P.checkView, write: [P.checkWork] },
  service_order: { view: P.serviceView, write: [P.serviceManage, P.serviceWork] },
  housekeeping_task: {
    view: P.housekeepingView,
    write: [P.housekeepingManage, P.housekeepingWork],
  },
  maintenance_order: {
    view: P.maintenanceView,
    write: [P.maintenanceManage, P.maintenanceWork],
  },
  table_booking: { view: P.tableBookingView, write: [P.tableBookingManage] },
  channel_booking: { view: P.channelView, write: [P.channelManage] },
  property: { view: P.view, write: [P.propertyManage] },
  room_type: { view: P.view, write: [P.propertyManage] },
  rate_plan: { view: P.view, write: [P.rateManage] },
  rate_restriction: { view: P.view, write: [P.rateManage] },
  pricing_rule: { view: P.view, write: [P.rateManage] },
  channel: { view: P.channelView, write: [P.channelManage] },
  outlet: { view: P.view, write: [P.outletManage] },
  outlet_hall: { view: P.view, write: [P.hallManage] },
  outlet_item: { view: P.view, write: [P.outletManage] },
  service: { view: P.serviceView, write: [P.serviceManage] },
};

/** Every permission that lets a member read some record's notes. */
export const VIEW_PERMISSIONS = [
  P.view,
  P.reservationView,
  P.guestView,
  P.folioView,
  P.checkView,
  P.serviceView,
  P.housekeepingView,
  P.maintenanceView,
  P.tableBookingView,
  P.channelView,
] as const;

/** Every permission that lets a member write some record's notes. */
export const WRITE_PERMISSIONS = [
  P.reservationManage,
  P.stayManage,
  P.guestManage,
  P.roomManage,
  P.housekeepingManage,
  P.housekeepingWork,
  P.folioCharge,
  P.paymentManage,
  P.checkWork,
  P.serviceManage,
  P.serviceWork,
  P.maintenanceManage,
  P.maintenanceWork,
  P.tableBookingManage,
  P.channelManage,
  P.propertyManage,
  P.rateManage,
  P.outletManage,
  P.hallManage,
] as const;

export const canView = (member: PluginMember, type: SubjectType) => member.can(RIGHTS[type].view);

export const canWrite = (member: PluginMember, type: SubjectType) =>
  RIGHTS[type].write.some((one) => member.can(one));

/** Refuses a member who may not write the notes of `type`. */
export const assertCanWrite = (member: PluginMember, type: SubjectType) => {
  const { write } = RIGHTS[type];

  if (!canWrite(member, type)) {
    throw fail('NOT_ALLOWED', `You need the ${write.join(' or ')} permission to write this note`, {
      permission: write[0],
    });
  }
};

/** What `NOT_FOUND` names when a subject is missing. */
const RECORDS: Record<SubjectType, RecordKind> = {
  reservation: 'reservation',
  group: 'group',
  guest: 'guest',
  room: 'room',
  folio: 'folio',
  check: 'check',
  service_order: 'service_order',
  housekeeping_task: 'task',
  maintenance_order: 'maintenance_order',
  table_booking: 'table_booking',
  channel_booking: 'channel_booking',
  property: 'property',
  room_type: 'room_type',
  rate_plan: 'rate_plan',
  rate_restriction: 'restriction',
  pricing_rule: 'price',
  channel: 'channel_connection',
  outlet: 'outlet',
  outlet_hall: 'outlet_hall',
  outlet_item: 'outlet_item',
  service: 'service',
};

/**
 * The subject's property and label; `NOT_FOUND` when the organisation has no such record, or
 * when it is in a property other than `propertyId` (a guest is in none, so in every one).
 */
export const subjectOf = async (tx: Tx, subject: NoteSubject, propertyId?: string) => {
  const record = await recordOf(tx, subject, propertyId);
  const elsewhere = Boolean(propertyId && record?.propertyId && record.propertyId !== propertyId);

  if (!record || elsewhere) {
    throw fail('NOT_FOUND', `No such ${subject.type.replaceAll('_', ' ')}`, {
      record: RECORDS[subject.type],
    });
  }

  return record;
};
