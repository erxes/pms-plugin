import { type ErrorMap, ORPCError } from '@orpc/server';
import { z } from 'zod';
import { RECORDS, type RecordKind } from './records.ts';

const Field = (...fields: [string, ...string[]]) => z.object({ field: z.enum(fields) });

/**
 * Every refusal the API answers with, by code: its status and the shape of its `data`, as
 * core's `ERRORS`. Every procedure declares them all, so clients branch on
 * `isDefinedError(error) && error.code === ...` with `error.data` typed, and the UI shows each
 * in Mongolian. The message stays English, for scripts. They are thrown with `fail()`.
 */
export const ERRORS = {
  // Who may call.
  NOT_ALLOWED: { status: 403, data: z.object({ permission: z.string() }) },
  PROPERTY_ACCESS: { status: 403, data: z.object({ propertyId: z.string().nullable() }) },
  /** `outletId` is null when what was asked spans every outlet. */
  NOT_IN_OUTLET: { status: 403, data: z.object({ outletId: z.string().nullable() }) },
  READ_ONLY: { status: 402 },
  PLAN_REQUIRED: { status: 402, data: z.object({ tier: z.enum(['plus', 'pro']) }) },
  PLAN_LIMIT: {
    status: 402,
    data: z.object({
      record: z.enum(RECORDS),
      max: z.int(),
      tier: z.enum(['starter', 'plus', 'pro']),
      /** The organisation's plan, which holds `max`. */
      current: z.enum(['free', 'starter', 'plus']),
    }),
  },
  BANK_ACCOUNT_CHANGED: { status: 409 },
  API_OFF: { status: 403 },
  BOOKING_OFF: { status: 403 },

  // Input another record or core refuses.
  NOT_FOUND: { status: 404, data: z.object({ record: z.enum(RECORDS) }) },
  TAKEN: {
    status: 409,
    data: Field(
      'code',
      'number',
      'idempotencyKey',
      'productId',
      'sourceId',
      'name',
      'propertyId',
      'externalId',
      'externalReference',
    ),
  },
  BATCH_TAKEN: { status: 409, data: z.object({ value: z.string() }) },
  INVALID_FILTER: { status: 400 },
  WRONG_PROPERTY: {
    status: 400,
    data: Field(
      'roomTypeId',
      'roomId',
      'ratePlanId',
      'reservationId',
      'groupId',
      'parentId',
      'toFolioId',
      'assigneeId',
      'serviceId',
      'tableIds',
      'hallId',
    ),
  },
  NOT_QUALIFIED: { status: 400, data: Field('assigneeId') },
  INVALID_PARENT: { status: 400 },
  PRODUCT_ARCHIVED: { status: 409 },

  // Dates, lengths and amounts.
  CHECK_OUT_BEFORE_CHECK_IN: { status: 400 },
  CHECK_IN_PAST: { status: 400, data: z.object({ today: z.iso.date() }) },
  FORECAST_PAST: { status: 400, data: z.object({ from: z.iso.date() }) },
  ENDS_BEFORE_START: { status: 400 },
  TOO_MANY_DAYS: { status: 400, data: z.object({ max: z.int() }) },
  TOO_MANY_ORDERS: { status: 409, data: z.object({ max: z.int() }) },
  AMOUNT_TOO_LARGE: { status: 400, data: z.object({ max: z.int() }) },
  STAY_LENGTH: {
    status: 409,
    data: z.object({ minStay: z.int().optional(), maxStay: z.int().optional() }),
  },
  MIN_STAY_ABOVE_MAX: { status: 400 },
  OCCUPANCY_LIMITS: { status: 400 },
  OCCUPANCY: {
    status: 409,
    data: z.object({ maxAdults: z.int(), maxChildren: z.int(), maxOccupancy: z.int() }),
  },
  DISCOUNT_TOO_BIG: { status: 400 },
  CURRENCY_MISMATCH: { status: 400, data: z.object({ currency: z.string() }) },
  CURRENCY_IN_USE: { status: 409, data: z.object({ currency: z.string() }) },
  ROLE_IN_USE: { status: 409, data: z.object({ staff: z.int() }) },
  PRESET_ROLE: { status: 409 },
  OWN_ACCESS: { status: 403 },
  NO_SUCH_MEMBER: { status: 404 },
  PROPERTY_IN_USE: { status: 409, data: z.object({ reservations: z.int() }) },
  PROPERTY_HAS_HISTORY: { status: 409, data: z.object({ reservations: z.int() }) },
  PROPERTY_NOT_IMPORTED: {
    status: 409,
    data: z.object({ reservations: z.int(), payments: z.int(), charges: z.int(), orders: z.int() }),
  },
  PRODUCT_REQUIRED: { status: 400 },
  DESCRIPTION_REQUIRED: { status: 400 },
  PRICE_REQUIRED: { status: 400 },
  PRICE_CHANGED: { status: 409, data: z.object({ due: z.int() }) },

  // A refund, void or discount above the property's limit waits for a second member's approval.
  APPROVAL_REQUIRED: { status: 409, data: z.object({ limit: z.int(), amount: z.int() }) },
  OWN_REQUEST: { status: 403 },
  NOTHING_TO_APPROVE: { status: 409 },

  // A record's status or the hotel's state refuses the action.
  WRONG_STATUS: { status: 409, data: z.object({ status: z.string() }) },
  PARENT_PRICES: { status: 409 },
  NO_RATE: { status: 409, data: z.object({ date: z.iso.date() }) },
  NO_AVAILABILITY: { status: 409, data: z.object({ nights: z.array(z.iso.date()) }) },
  // `roomId` and `room` (its number) let a form mark the one choice that became unavailable.
  ROOM_TAKEN: {
    status: 409,
    data: z.object({
      roomId: z.string(),
      room: z.string(),
      reservationId: z.string(),
      number: z.string(),
    }),
  },
  ROOM_BLOCKED: { status: 409, data: z.object({ roomId: z.string(), room: z.string() }) },
  // Blocking, re-typing or removing a room that a reservation still holds: move it out first.
  ROOM_RESERVED: {
    status: 409,
    data: z.object({
      roomId: z.string(),
      room: z.string(),
      reservationId: z.string(),
      number: z.string(),
    }),
  },
  ROOM_OCCUPIED: { status: 409 },
  GROUP_NOT_BOOKED: { status: 409 },
  GROUP_CHECKED_IN: { status: 409 },
  GROUP_SIZE: { status: 400 },
  QUANTITY_WITH_ROOM: { status: 400 },
  ROOM_SERVICE_ORDER: { status: 409 },
  HOLD_DEADLINE: { status: 400 },
  GROUP_SHORT: {
    status: 409,
    data: z.object({
      shortages: z.array(
        z.object({
          roomTypeId: z.string(),
          roomTypeName: z.string(),
          night: z.iso.date(),
          needed: z.int(),
          available: z.int(),
        }),
      ),
    }),
  },
  ROOM_FOLIO_PAID: { status: 409 },
  ROOM_ARCHIVED: { status: 409 },
  ROOM_TYPE_HAS_ROOMS: { status: 409 },
  NOT_FINISHED: { status: 409, data: z.object({ status: z.string(), checkOut: z.iso.date() }) },
  ROOM_NOT_READY: { status: 409, data: z.object({ state: z.string() }) },
  ROOM_REQUIRED: { status: 409 },
  ROOM_ONLY: { status: 400 },
  ALREADY_IN_ROOM: { status: 400 },
  NOT_LATER: { status: 400, data: z.object({ checkOut: z.iso.date() }) },
  GUEST_REQUIRED: { status: 409 },
  GUEST_DETAILS_MISSING: {
    status: 409,
    data: z.object({
      missing: z.array(z.enum(['phone', 'email', 'nationality', 'document'])),
      customerId: z.string(),
    }),
  },
  TOO_EARLY: { status: 409, data: z.object({ checkIn: z.iso.date() }) },
  TOO_LATE: { status: 409, data: z.object({ checkOut: z.iso.date() }) },
  NOT_ARRIVED: { status: 409, data: z.object({ checkIn: z.iso.date() }) },
  NOT_IN_HOUSE: { status: 409 },
  OUTSIDE_STAY: { status: 400, data: z.object({ checkIn: z.iso.date(), checkOut: z.iso.date() }) },
  SERVICE_CLOSED: {
    status: 409,
    data: z.object({ opensAt: z.string().nullable(), closesAt: z.string().nullable() }),
  },
  ORDERS_OPEN: { status: 409, data: z.object({ count: z.int() }) },
  KITCHEN_IN_USE: { status: 409, data: z.object({ services: z.int(), orders: z.int() }) },
  EMPTY_CHECK: { status: 409 },

  // Goods: core keeps their stock at each outlet's branch and department.
  NO_STOCK: { status: 409, data: z.object({ productId: z.string(), name: z.string() }) },
  NO_STOCK_PLACE: { status: 409, data: z.object({ outletId: z.string(), outlet: z.string() }) },
  STOCK_OUTLET_REQUIRED: { status: 400 },
  STOCK_ACCESS: { status: 403 },
  CHANGED_MEANWHILE: { status: 409 },
  NOTHING_TO_SEND: { status: 409 },
  REASON_REQUIRED: { status: 400 },
  QUANTITY_TOO_BIG: { status: 400, data: z.object({ max: z.int() }) },
  TABLE_IN_USE: { status: 409, data: z.object({ check: z.string() }) },
  PLAN_CHANGED: { status: 409 },
  NO_ROOM: { status: 409, data: z.object({ count: z.int() }) },
  TABLE_TAKEN: { status: 409, data: z.object({ tables: z.string() }) },
  WRONG_PLACE: { status: 400 },
  TOO_LONG: { status: 400, data: z.object({ max: z.int() }) },
  HOLD_GONE: { status: 409 },

  // Folios and payments.
  BALANCE_DUE: { status: 409, data: z.object({ balance: z.int(), folioId: z.string() }) },
  FOLIO_CLOSED: { status: 409 },
  DAY_CLOSED: { status: 409, data: z.object({ closedThrough: z.iso.date().nullable() }) },
  DAY_NOT_READY: { status: 409, data: z.object({ checks: z.array(z.string()) }) },
  EXCEPTIONS_NOT_ACKNOWLEDGED: { status: 409, data: z.object({ exceptions: z.array(z.string()) }) },
  NO_FOLIO: { status: 409 },
  NOTHING_DUE: { status: 409, data: z.object({ due: z.int() }) },
  METHOD_OFF: { status: 409, data: z.object({ method: z.string() }) },
  GATEWAY_OFF: { status: 409, data: z.object({ gatewayId: z.string() }) },
  NO_GATEWAY: { status: 409, data: z.object({ gatewayId: z.string() }) },
  DUPLICATE_GATEWAY_KIND: { status: 400 },
  NO_EBARIMT: { status: 409, data: z.object({ ebarimtId: z.string() }) },
  USE_REFUND: { status: 409 },
  REFUND_TOO_MUCH: {
    status: 409,
    data: z.object({ left: z.int(), currency: z.string().optional() }),
  },
  HAS_REFUNDS: { status: 409 },
  NOT_AN_INVOICE: { status: 409 },
  NOT_RECEIPTABLE: { status: 400 },
  NOT_MOVABLE: { status: 409 },
  NOT_SPLITTABLE: { status: 409 },
  CURRENCIES_DIFFER: { status: 409 },
  NOT_BOOKED_ONLINE: { status: 409 },
  CONTACT_HOTEL: { status: 409 },
  NO_ONLINE_PAYMENT: { status: 409 },
  EBARIMT_NOT_SET_UP: { status: 409 },
  EBARIMT_CONFIG_OFF: { status: 409 },
  RECEIPT_NOT_PRINTABLE: { status: 409 },
  SAME_CURRENCY: { status: 400 },
  CURRENCY_OFF: { status: 409, data: z.object({ currency: z.string() }) },
  NO_EXCHANGE_RATE: { status: 409, data: z.object({ currency: z.string() }) },
  FOREIGN_CASH_ONLY: { status: 400 },
  CHANGE_TOO_MUCH: { status: 400, data: z.object({ max: z.int() }) },

  // Restrictions and channel managers.
  CLOSED: {
    status: 409,
    data: z.object({
      field: z.enum(['stopSell', 'closedToArrival', 'closedToDeparture']),
      date: z.string(),
    }),
  },
  NO_CHANNEL_ACCOUNT: { status: 409 },
  CHANNEL_KEY_REFUSED: { status: 409 },
  CHANNEL_REFUSED: { status: 409, data: z.object({ reason: z.string() }) },
  CHANNEL_DOWN: { status: 502 },
  NOT_MAPPED: { status: 409 },

  // MTO, the tourism association a hotel sends its tourist counts to.
  UNTRUSTED_NETWORK: { status: 403 },
  MTO_CODE_REFUSED: { status: 409 },
  MTO_WRONG_ORGANIZATION: { status: 409 },
  MTO_REFUSED: { status: 409, data: z.object({ code: z.string(), reason: z.string() }) },
  MTO_DOWN: { status: 502 },
  MTO_NOT_CONNECTED: { status: 409 },
  MTO_NO_REGISTRATION: { status: 404 },
  MTO_NOT_A_MEMBER: { status: 403 },
  MTO_CONFLICT: { status: 409 },
  MTO_INVALID: { status: 400, data: z.object({ reason: z.string() }) },
  MTO_NOT_FOUND: { status: 404 },
  // Cash drawer shifts.
  SHIFTS_OFF: { status: 409 },
  DRAWER_OFF: { status: 409 },
  DRAWER_IN_USE: { status: 409 },
  SHIFTS_IN_USE: { status: 409, data: z.object({ drawers: z.array(z.string()) }) },
  DRAWER_TAKEN: { status: 409 },
  SHIFT_OPEN: { status: 409 },
  SHIFT_CLOSED: { status: 409 },
  NOT_HOLDER: { status: 403 },
  NO_SHIFT: { status: 409 },
  SHIFT_ELSEWHERE: { status: 409, data: z.object({ propertyId: z.string() }) },
  NOT_ENOUGH_CASH: { status: 409, data: z.object({ cash: z.int() }) },
  COUNT_REQUIRED: { status: 400, data: z.object({ currency: z.string() }) },
} satisfies ErrorMap;

export type ErrorCode = keyof typeof ERRORS;

type DataOf<C extends ErrorCode> = (typeof ERRORS)[C] extends { data: infer S extends z.ZodType }
  ? z.input<S>
  : undefined;

/** A refusal: one of the codes above, with its status and the `data` it declares. */
export const fail = <C extends ErrorCode>(
  code: C,
  message: string,
  ...[data]: DataOf<C> extends undefined ? [] : [data: DataOf<C>]
) => new ORPCError(code, { status: ERRORS[code].status, message, data, defined: true });

/**
 * A refusal the state of the hotel caused (409: sold out, no rate, too many guests), as opposed
 * to a bad request or a fault. The caller may report it and carry on.
 */
export const isConflict = (error: unknown): error is ORPCError<ErrorCode, unknown> =>
  error instanceof ORPCError && error.defined && error.status === 409;

/** `row`, or `NOT_FOUND` naming the record when there is none. */
export const found = <T>(row: T | undefined, record: RecordKind): T => {
  if (row === undefined) {
    throw fail('NOT_FOUND', `No such ${record.replaceAll('_', ' ')}`, { record });
  }

  return row;
};
