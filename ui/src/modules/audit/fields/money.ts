import { CHARGE_ROUTES } from '@/folios/constants/chargeRoutes.ts';
import type { AuditedRecord, FieldKind, RecordFields } from './types.ts';

const text = { kind: 'text' } as const;
const chargeName = { kind: 'chargeName' } as const;
const number = { kind: 'number' } as const;
const money = { kind: 'money' } as const;

/** A payment's amounts are in the folio's currency; its `currency` column is the foreign cash's. */
const folioMoney = { kind: 'money', currency: 'property' } as const;
const date = { kind: 'date' } as const;
const datetime = { kind: 'datetime' } as const;
const boolean = { kind: 'boolean' } as const;
const member = { kind: 'member' } as const;
const customer = { kind: 'customer' } as const;
const changed = { kind: 'changed' } as const;
const hidden = { kind: 'hidden' } as const;
const other = { kind: 'ref', to: 'other' } as const;
const ref = (to: AuditedRecord) => ({ kind: 'ref', to }) as const;
const oneOf = (values: Readonly<Record<string, string>>): FieldKind => ({ kind: 'enum', values });

const METHODS = oneOf({
  invoice: 'Invoice',
  cash: 'Cash',
  card: 'Card',
  bank_transfer: 'Bank transfer',
  other: 'Other',
  ota: 'OTA',
});

const OPEN_CLOSED = { open: 'Open', closed: 'Closed' } as const;

/** Money and the day: folios, charges, payments, day closes, restaurant checks, drawers and shifts. */
export const MONEY_FIELDS = {
  folio: {
    number: { label: 'Number', kind: text },
    property_id: { label: 'Property', kind: ref('property') },
    reservation_id: { label: 'Reservation', kind: ref('reservation') },
    group_id: { label: 'Group', kind: other },
    name: { label: 'Split folio', kind: text },
    payer_id: { label: 'Payer', kind: customer },
    routes: {
      label: 'Takes',
      kind: {
        kind: 'list',
        of: oneOf(Object.fromEntries(CHARGE_ROUTES.map(({ route, label }) => [route, label]))),
      },
    },
    currency: { label: 'Currency', kind: text },
    status: { label: 'Status', kind: oneOf(OPEN_CLOSED) },
    closed_at: { label: 'Closed at', kind: datetime },
    closed_by: { label: 'Closed by', kind: member },
  },
  charge: {
    folio_id: { label: 'Folio', kind: ref('folio') },
    kind: {
      label: 'Type',
      kind: oneOf({
        room: 'Room',
        service: 'Service',
        fee: 'Fee',
        adjustment: 'Adjustment',
        discount: 'Discount',
      }),
    },
    description: { label: 'Description', kind: chargeName },
    service_date: { label: 'Service date', kind: date },
    quantity: { label: 'Quantity', kind: number },
    unit_price: { label: 'Unit price', kind: money },
    tax_amount: { label: 'Tax', kind: money },
    amount: { label: 'Amount', kind: money },
    product_id: { label: 'Product', kind: other },
    source_type: {
      label: 'Posted from',
      kind: oneOf({
        room_night: 'Room night',
        discount: 'Discount',
        cancellation_fee: 'Cancellation fee',
        no_show_fee: 'No-show fee',
        early_departure_fee: 'Early departure fee',
        shortening_fee: 'Shortened stay fee',
        service_order: 'Service order',
        check_line: 'Restaurant',
        import: 'Imported',
      }),
    },
    source_id: { label: 'Posted from', kind: hidden },
    voided_at: { label: 'Voided at', kind: datetime },
    voided_by: { label: 'Voided by', kind: member },
    void_reason: { label: 'Void reason', kind: text },
    created_by: { label: 'Posted by', kind: member },
  },
  payment: {
    folio_id: { label: 'Folio', kind: ref('folio') },
    method: { label: 'Payment method', kind: METHODS },
    invoice_id: { label: 'Invoice', kind: other },
    reference: { label: 'Reference', kind: text },
    amount: { label: 'Amount', kind: folioMoney },
    paid_amount: { label: 'Paid', kind: folioMoney },
    refunded_amount: { label: 'Refunded', kind: folioMoney },
    status: {
      label: 'Status',
      kind: oneOf({
        pending: 'Pending',
        paid: 'Paid',
        refunded: 'Refunded',
        cancelled: 'Cancelled',
        expired: 'Expired',
        failed: 'Failed',
      }),
    },
    idempotency_key: { label: 'Reference', kind: hidden },
    created_by: { label: 'Recorded by', kind: member },
    receipt_group_id: { label: 'eBarimt', kind: hidden },
    receipt_requested_at: { label: 'eBarimt requested at', kind: datetime },
    receipt_invoice_id: { label: 'eBarimt', kind: other },
    receipt_error: { label: 'eBarimt error', kind: text },
    currency: { label: 'Currency', kind: text },
    foreign_amount: { label: 'Foreign cash', kind: money },
    foreign_refunded: { label: 'Foreign cash refunded', kind: money },
    rate: { label: 'Exchange rate', kind: number },
    change_given: { label: 'Change given', kind: folioMoney },
  },
  day_close: {
    property_id: { label: 'Property', kind: ref('property') },
    day: { label: 'Business day', kind: date },
    rooms: { label: 'Rooms', kind: number },
    sold: { label: 'Rooms sold', kind: number },
    room_revenue: { label: 'Room revenue', kind: money },
    revenue: { label: 'Revenue', kind: money },
    paid: { label: 'Payments', kind: money },
    arrivals: { label: 'Arrivals', kind: number },
    departures: { label: 'Departures', kind: number },
    no_shows: { label: 'No-show', kind: number },
    exceptions: { label: 'Exceptions', kind: changed },
    reconciliation: { label: 'Reconciliation', kind: changed },
    closed_by: { label: 'Closed by', kind: member },
    reopened_at: { label: 'Reopened at', kind: datetime },
    reopened_by: { label: 'Reopened by', kind: member },
    reopen_approved_by: { label: 'Reopen approved by', kind: member },
    reopen_reason: { label: 'Reopen reason', kind: text },
  },
  check: {
    number: { label: 'Number', kind: text },
    property_id: { label: 'Property', kind: ref('property') },
    outlet_id: { label: 'Outlet', kind: other },
    table_id: { label: 'Table', kind: hidden },
    table_name: { label: 'Table', kind: text },
    covers: { label: 'Covers', kind: number },
    discount_kind: {
      label: 'Discount type',
      kind: oneOf({ percent: 'Percent', amount: 'Amount' }),
    },
    discount_value: { label: 'Discount', kind: changed },
    approved_reduction: { label: 'Approved reduction', kind: money },
    discount_reason: { label: 'Discount reason', kind: text },
    status: { label: 'Status', kind: oneOf({ ...OPEN_CLOSED, voided: 'Voided' }) },
    reservation_id: { label: 'Reservation', kind: ref('reservation') },
    folio_id: { label: 'Folio', kind: ref('folio') },
    closed_at: { label: 'Closed at', kind: datetime },
    closed_by: { label: 'Closed by', kind: member },
    void_reason: { label: 'Void reason', kind: text },
    created_by: { label: 'Opened by', kind: member },
  },
  check_line: {
    check_id: { label: 'Check', kind: ref('check') },
    item_id: { label: 'Name', kind: hidden },
    product_id: { label: 'Product', kind: hidden },
    name: { label: 'Name', kind: text },
    quantity: { label: 'Quantity', kind: number },
    base_unit_price: { label: 'Base unit price', kind: money },
    unit_price: { label: 'Unit price', kind: money },
    note: { label: 'Note', kind: text },
    status: {
      label: 'Status',
      kind: oneOf({
        new: 'line-new',
        sent: 'line-sent',
        ready: 'line-ready',
        served: 'line-served',
      }),
    },
    sent_at: { label: 'Sent to kitchen at', kind: datetime },
    sent_by: { label: 'Sent to kitchen by', kind: member },
    ready_at: { label: 'Ready at', kind: datetime },
  },
  cash_drawer: {
    property_id: { label: 'Property', kind: ref('property') },
    name: { label: 'Drawer name', kind: text },
    active: { label: 'Active', kind: boolean },
    created_by: { label: 'Created', kind: member },
  },
  shift: {
    property_id: { label: 'Property', kind: ref('property') },
    drawer_id: { label: 'Cash drawer', kind: ref('cash_drawer') },
    period_name: { label: 'Shift', kind: text },
    period_ends_at: { label: 'Expected end', kind: datetime },
    holder_id: { label: 'Holder', kind: member },
    opened_at: { label: 'Opened', kind: datetime },
    opening_expected: { label: 'Expected at opening', kind: money },
    opening_counted: { label: 'Counted at opening', kind: money },
    opening_reason: { label: 'Opening difference reason', kind: text },
    closed_at: { label: 'Closed at', kind: datetime },
    closed_by: { label: 'Closed by', kind: member },
    closing_expected: { label: 'Expected at closing', kind: money },
    closing_counted: { label: 'Counted at closing', kind: money },
    closing_reason: { label: 'Closing difference reason', kind: text },
    left_in_drawer: { label: 'Left in drawer', kind: money },
    foreign_counts: { label: 'Foreign cash counts', kind: changed },
  },
  drawer_movement: {
    shift_id: { label: 'Shift', kind: ref('shift') },
    kind: {
      label: 'Type',
      kind: oneOf({
        payment: 'Payment',
        refund: 'Refund',
        removal: 'Removal',
        cash_in: 'Cash in',
        cash_out: 'Cash out',
      }),
    },
    method: { label: 'Payment method', kind: METHODS },
    currency: { label: 'Currency', kind: text },
    amount: { label: 'Amount', kind: money },
    payment_id: { label: 'Payment', kind: ref('payment') },
    note: { label: 'Note', kind: text },
    created_by: { label: 'Recorded by', kind: member },
  },
} satisfies Record<string, RecordFields>;
