import type { DataField } from '@erxes/core-contract';

const BLUE = '#2563eb';
const GREEN = '#16a34a';
const RED = '#dc2626';
const GREY = '#64748b';
const YELLOW = '#ca8a04';

export const EVENTS = [
  ['pms.reservation.created', 'Reservation created', 'IconCalendarEvent', BLUE],
  ['pms.reservation.updated', 'Reservation updated', 'IconCalendarEvent', GREY],
  ['pms.reservation.confirmed', 'Reservation confirmed', 'IconCalendarEvent', GREEN],
  ['pms.reservation.cancelled', 'Reservation cancelled', 'IconCalendarEvent', RED],
  ['pms.reservation.no_show', 'Guest did not arrive', 'IconCalendarEvent', RED],
  ['pms.reservation.unplaced', 'Deposit paid, but no room free', 'IconCalendarEvent', RED],
  ['pms.inventory_hold.created', 'Room held', 'IconLock', GREY],
  ['pms.inventory_hold.confirmed', 'Held room became a reservation', 'IconLock', GREEN],
  ['pms.inventory_hold.released', 'Held room released', 'IconLock', GREY],
  ['pms.stay.checked_in', 'Guest checked in', 'IconUserCheck', GREEN],
  ['pms.stay.checked_out', 'Guest checked out', 'IconUserCheck', GREY],
  ['pms.stay.room_moved', 'Guest moved to another room', 'IconBed', YELLOW],
  ['pms.room.status_changed', 'Room status changed', 'IconBed', BLUE],
  ['pms.housekeeping.task_created', 'Housekeeping task created', 'IconSparkles', BLUE],
  ['pms.housekeeping.task_assigned', 'Housekeeping task assigned', 'IconSparkles', BLUE],
  ['pms.housekeeping.task_completed', 'Housekeeping task completed', 'IconSparkles', GREEN],
  ['pms.maintenance.order_created', 'Maintenance order opened', 'IconTool', YELLOW],
  ['pms.maintenance.order_assigned', 'Maintenance order assigned', 'IconTool', BLUE],
  ['pms.maintenance.order_completed', 'Maintenance order completed', 'IconTool', GREEN],
  ['pms.service.ordered', 'Service ordered', 'IconBellRinging', YELLOW],
  ['pms.service.done', 'Service delivered', 'IconBellRinging', GREEN],
  ['pms.service.cancelled', 'Service order cancelled', 'IconBellRinging', RED],
  ['pms.folio.balance_changed', 'Folio balance changed', 'IconReceipt', BLUE],
  ['pms.folio.payment_received', 'Payment received', 'IconCash', GREEN],
  ['pms.folio.payment_refunded', 'Payment refunded', 'IconCash', RED],
  ['pms.property.changed', 'Property changed', 'IconBuilding', GREY],
  ['pms.room_type.changed', 'Room type changed', 'IconBed', GREY],
  ['pms.rate_plan.changed', 'Rate plan changed', 'IconTag', GREY],
  ['pms.channel.connected', 'Channel connection started', 'IconPlugConnected', GREEN],
  ['pms.channel.failing', 'Channel connection failing', 'IconPlugConnectedX', RED],
  ['pms.channel_booking.needs_attention', 'OTA booking needs attention', 'IconWorld', YELLOW],
  ['pms.inventory.oversold', 'Rooms oversold', 'IconAlertTriangle', RED],
] as const;

export type EventType = (typeof EVENTS)[number][0];

const field = <Key extends string>(key: Key, label: string, type: DataField['type'] = 'text') => ({
  key,
  label,
  type,
});

const PROPERTY = field('propertyId', 'Property');
const ROOM_TYPE = field('roomTypeId', 'Room type');
const ROOM = field('roomId', 'Room');
const RESERVATION = field('reservationId', 'Reservation');
const NUMBER = field('number', 'Reservation number');
const CHECK_IN = field('checkIn', 'Check-in', 'date');
const CHECK_OUT = field('checkOut', 'Check-out', 'date');
const REFERENCE = field('externalReference', 'Outside reference');
const REASON = field('reason', 'Reason');
const STAY = field('stayId', 'Stay');
const ROOM_NUMBER = field('roomNumber', 'Room number');
const TASK = field('taskId', 'Housekeeping task');
const ORDER = field('orderId', 'Maintenance order');
const ASSIGNEE = field('assigneeId', 'Assignee', 'member');
const PRIORITY = field('priority', 'Priority');
const CATEGORY = field('category', 'Category');
const OUT_OF_ORDER = field('outOfOrder', 'Room out of order', 'boolean');
const CURRENCY = field('currency', 'Currency');
const CHANGED = field('changed', 'Changed fields', 'list');
const CONNECTION = field('connectionId', 'Channel connection');
const OTA = field('ota', 'OTA');

const RESERVATION_FIELDS = [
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
const CONFIRMED_FIELDS = [
  ...RESERVATION_FIELDS,
  field('roomTypeName', 'Room type name'),
  field('nightCount', 'Nights', 'number'),
];

const ENDED_FIELDS = [
  ...RESERVATION_FIELDS,
  REASON,
  field('fee', 'Fee', 'number'),
  field('refundDue', 'Refund due', 'number'),
];

const HOLD_FIELDS = [
  field('holdId', 'Hold'),
  PROPERTY,
  ROOM_TYPE,
  CHECK_IN,
  CHECK_OUT,
  field('expiresAt', 'Expires', 'date'),
  REFERENCE,
];

const STAY_FIELDS = [STAY, RESERVATION, NUMBER, PROPERTY];

const SERVICE_ORDER_FIELDS = [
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

const PAYMENT_FIELDS = [
  field('paymentId', 'Payment'),
  field('folioId', 'Folio'),
  RESERVATION,
  field('method', 'Method'),
  field('amount', 'Amount', 'number'),
  CURRENCY,
];

const EVENT_FIELDS = {
  'pms.reservation.created': [...RESERVATION_FIELDS, field('heldUntil', 'Held until', 'date')],
  'pms.reservation.updated': [
    ...RESERVATION_FIELDS,
    field('previousTotal', 'Previous total', 'number'),
    field('change', 'What changed'),
    field('fee', 'Fee', 'number'),
  ],
  'pms.reservation.confirmed': CONFIRMED_FIELDS,
  'pms.reservation.cancelled': ENDED_FIELDS,
  'pms.reservation.no_show': ENDED_FIELDS,
  'pms.inventory_hold.created': HOLD_FIELDS,
  'pms.inventory_hold.confirmed': [...HOLD_FIELDS, RESERVATION],
  'pms.inventory_hold.released': HOLD_FIELDS,
  'pms.stay.checked_in': [
    ...STAY_FIELDS,
    ROOM,
    ROOM_NUMBER,
    field('guestId', 'Guest'),
    field('early', 'Early check-in', 'boolean'),
    field('checkedInAt', 'Checked in at', 'date'),
  ],
  'pms.stay.checked_out': [
    ...STAY_FIELDS,
    ROOM,
    ROOM_NUMBER,
    field('late', 'Late check-out', 'boolean'),
    field('balance', 'Balance left', 'number'),
    field('earlyDepartureFee', 'Early departure fee', 'number'),
    field('feeWaived', 'Fee waived', 'number'),
    field('checkedOutAt', 'Checked out at', 'date'),
  ],
  'pms.stay.room_moved': [
    ...STAY_FIELDS,
    field('fromRoomId', 'Old room'),
    field('fromRoomNumber', 'Old room number'),
    field('toRoomId', 'New room'),
    field('toRoomNumber', 'New room number'),
    REASON,
  ],
  'pms.room.status_changed': [
    ROOM,
    field('number', 'Room number'),
    PROPERTY,
    field('from', 'Old status'),
    field('to', 'New status'),
    REASON,
  ],
  'pms.housekeeping.task_created': [
    TASK,
    PROPERTY,
    ROOM,
    field('type', 'Task type'),
    PRIORITY,
    ASSIGNEE,
    field('dueAt', 'Due', 'date'),
  ],
  'pms.housekeeping.task_completed': [
    TASK,
    PROPERTY,
    ROOM,
    field('type', 'Task type'),
    ASSIGNEE,
    field('awaitingInspection', 'Waits for inspection', 'boolean'),
    field('completedAt', 'Completed at', 'date'),
  ],
  'pms.maintenance.order_created': [
    ORDER,
    field('number', 'Order number'),
    PROPERTY,
    ROOM,
    ROOM_NUMBER,
    CATEGORY,
    PRIORITY,
    OUT_OF_ORDER,
    ASSIGNEE,
  ],
  'pms.maintenance.order_completed': [
    ORDER,
    field('number', 'Order number'),
    PROPERTY,
    ROOM,
    CATEGORY,
    OUT_OF_ORDER,
    field('costAmount', 'Cost', 'number'),
    field('costReference', 'Cost reference'),
    field('completedAt', 'Completed at', 'date'),
  ],
  'pms.service.ordered': [
    ...SERVICE_ORDER_FIELDS,
    field('wantedAt', 'Wanted at', 'date'),
    field('note', 'Note'),
  ],
  'pms.service.done': [
    ...SERVICE_ORDER_FIELDS,
    field('amount', 'Amount', 'number'),
    field('doneAt', 'Done at', 'date'),
  ],
  'pms.service.cancelled': [...SERVICE_ORDER_FIELDS, REASON, field('by', 'Cancelled by')],
  'pms.folio.balance_changed': [
    field('folioId', 'Folio'),
    field('number', 'Folio number'),
    RESERVATION,
    CURRENCY,
    REASON,
    field('charges', 'Charges', 'number'),
    field('paid', 'Paid', 'number'),
    field('refunded', 'Refunded', 'number'),
    field('balance', 'Balance', 'number'),
  ],
  'pms.folio.payment_received': PAYMENT_FIELDS,
  'pms.folio.payment_refunded': [...PAYMENT_FIELDS, field('refunded', 'Refunded', 'number')],
  'pms.reservation.unplaced': RESERVATION_FIELDS,
  'pms.housekeeping.task_assigned': [
    TASK,
    PROPERTY,
    ROOM,
    field('type', 'Task type'),
    PRIORITY,
    ASSIGNEE,
  ],
  'pms.maintenance.order_assigned': [
    ORDER,
    field('number', 'Order number'),
    PROPERTY,
    ROOM,
    PRIORITY,
    ASSIGNEE,
  ],
  'pms.property.changed': [PROPERTY, CHANGED],
  'pms.room_type.changed': [ROOM_TYPE, CHANGED],
  'pms.rate_plan.changed': [field('ratePlanId', 'Rate plan'), CHANGED],
  'pms.channel.connected': [CONNECTION, PROPERTY, field('adapter', 'Channel manager')],
  'pms.channel.failing': [CONNECTION, PROPERTY, field('error', 'Error')],
  'pms.channel_booking.needs_attention': [
    CONNECTION,
    PROPERTY,
    field('channelBookingId', 'OTA booking'),
    OTA,
    field('otaReference', 'OTA booking number'),
    field('issue', 'What to fix'),
  ],
  'pms.inventory.oversold': [
    PROPERTY,
    ROOM_TYPE,
    RESERVATION,
    NUMBER,
    OTA,
    field('nights', 'Oversold nights', 'list'),
    field('short', 'Rooms short', 'number'),
  ],
} satisfies Record<EventType, DataField[]>;

export type PayloadOf<Type extends EventType> = Record<
  (typeof EVENT_FIELDS)[Type][number]['key'],
  unknown
>;

const CUSTOMER_EVENTS = ['pms.reservation.', 'pms.stay.', 'pms.service.'];

export const EVENT_MANIFEST = {
  events: EVENTS.map(([type, label]) => ({
    type,
    label,
    subject: CUSTOMER_EVENTS.some((prefix) => type.startsWith(prefix))
      ? ('customer' as const)
      : undefined,
    fields: EVENT_FIELDS[type],
  })),
  activityTypes: EVENTS.map(([type, label, icon, color]) => ({ type, label, icon, color })),
};
