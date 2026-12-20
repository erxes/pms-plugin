import type { DataField } from '@erxes/core-contract';

/** The fields events' payloads show in core: one per key, grouped by the record they tell of. */
export const field = <Key extends string>(
  key: Key,
  label: string,
  type: DataField['type'] = 'text',
) => ({
  key,
  label,
  type,
});

export const PROPERTY = field('propertyId', 'Property');
export const ROOM_TYPE = field('roomTypeId', 'Room type');
export const ROOM = field('roomId', 'Room');
export const RESERVATION = field('reservationId', 'Reservation');
export const NUMBER = field('number', 'Reservation number');
const CHECK_IN = field('checkIn', 'Check-in', 'date');
const CHECK_OUT = field('checkOut', 'Check-out', 'date');
const REFERENCE = field('externalReference', 'Outside reference');
export const REASON = field('reason', 'Reason');
const STAY = field('stayId', 'Stay');
export const ROOM_NUMBER = field('roomNumber', 'Room number');
export const TASK = field('taskId', 'Housekeeping task');
export const ORDER = field('orderId', 'Maintenance order');
export const ASSIGNEE = field('assigneeId', 'Assignee', 'member');
export const PRIORITY = field('priority', 'Priority');
export const CATEGORY = field('category', 'Category');
export const OUT_OF_ORDER = field('outOfOrder', 'Room out of order', 'boolean');
export const CURRENCY = field('currency', 'Currency');
export const CHANGED = field('changed', 'Changed fields', 'list');
export const CONNECTION = field('connectionId', 'Channel connection');
export const OTA = field('ota', 'OTA');

export const RESERVATION_FIELDS = [
  RESERVATION,
  NUMBER,
  PROPERTY,
  ROOM_TYPE,
  ROOM,
  field('ratePlanId', 'Rate plan'),
  field('groupId', 'Group'),
  field('channel', 'Channel'),
  CHECK_IN,
  CHECK_OUT,
  field('adults', 'Adults', 'number'),
  field('children', 'Children', 'number'),
  field('status', 'Status'),
  field('total', 'Total', 'number'),
  CURRENCY,
  REFERENCE,
];

// What a confirmation letter needs beyond the ids.
export const CONFIRMED_FIELDS = [
  ...RESERVATION_FIELDS,
  field('roomTypeName', 'Room type name'),
  field('nightCount', 'Nights', 'number'),
];

const ENDED_MONEY = [field('fee', 'Fee', 'number'), field('refundDue', 'Refund due', 'number')];

// A no-show has no reason to give: the guest did not come.
export const NO_SHOW_FIELDS = [...RESERVATION_FIELDS, ...ENDED_MONEY];

export const CANCELLED_FIELDS = [...RESERVATION_FIELDS, REASON, ...ENDED_MONEY];

export const HOLD_FIELDS = [
  field('holdId', 'Hold'),
  PROPERTY,
  ROOM_TYPE,
  CHECK_IN,
  CHECK_OUT,
  field('expiresAt', 'Expires', 'date'),
  REFERENCE,
];

export const STAY_FIELDS = [STAY, RESERVATION, NUMBER, PROPERTY];

export const SERVICE_ORDER_FIELDS = [
  field('serviceOrderId', 'Service order'),
  field('serviceId', 'Service'),
  field('name', 'Service name'),
  field('quantity', 'Quantity', 'number'),
  field('unitPrice', 'Unit price', 'number'),
  CURRENCY,
  PROPERTY,
  RESERVATION,
  NUMBER,
  ROOM_NUMBER,
  field('channel', 'Channel'),
];

export const SHIFT_FIELDS = [
  field('shiftId', 'Cash shift'),
  field('drawer', 'Cash drawer'),
  CURRENCY,
];

export const COUNT_FIELDS = [
  field('expected', 'Expected cash', 'number'),
  field('counted', 'Counted cash', 'number'),
  field('difference', 'Difference', 'number'),
  field('foreign', 'Foreign cash'),
  REASON,
];

export const PAYMENT_FIELDS = [
  field('paymentId', 'Payment'),
  field('folioId', 'Folio'),
  RESERVATION,
  field('method', 'Method'),
  field('amount', 'Amount', 'number'),
  CURRENCY,
];
