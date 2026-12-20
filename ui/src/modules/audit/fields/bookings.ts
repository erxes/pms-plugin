import type { Approval } from '@/approvals/types.ts';
import type { ChannelBooking } from '@/channels/types/channel.ts';
import type { ReservationDetail } from '~/lib/api.ts';
import type { RecordFields } from './types.ts';

type StayStatus = NonNullable<ReservationDetail['stay']>['status'];

// The keys the reservation, stay, channel and approval pages already name these codes by.
const RESERVATION_STATUSES = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  checked_in: 'Checked in',
  checked_out: 'Checked out',
  cancelled: 'Cancelled',
  no_show: 'No show',
} satisfies Record<ReservationDetail['status'], string>;

const CHANNELS = {
  direct: 'Direct',
  walk_in: 'Walk-in',
  phone: 'Phone',
  website: 'Website',
  ota: 'OTA',
  agent: 'Agent',
  api: 'API',
} satisfies Record<ReservationDetail['channel'], string>;

const STAY_STATUSES = {
  in_house: 'In house',
  checked_out: 'Checked out',
} satisfies Record<StayStatus, string>;

const BOOKING_STATUSES = {
  new: 'New',
  modified: 'Modified',
  cancelled: 'Cancelled',
} satisfies Record<ChannelBooking['status'], string>;

const BOOKING_STATES = {
  received: 'Received',
  applied: 'Applied',
  needs_attention: 'Needs attention',
} satisfies Record<ChannelBooking['state'], string>;

const APPROVAL_KINDS = {
  refund: 'approval-refund',
  void: 'approval-void',
  discount: 'approval-discount',
  rate_override: 'approval-rate_override',
  day_reopen: 'approval-day_reopen',
} satisfies Record<Approval['kind'], string>;

const APPROVAL_STATUSES = {
  pending: 'Pending',
  processing: 'Processing',
  approved: 'Approved',
  rejected: 'Rejected',
} satisfies Record<Approval['status'], string>;

const reservation: RecordFields = {
  number: { label: 'Reservation number', kind: { kind: 'text' } },
  property_id: { label: 'Property', kind: { kind: 'ref', to: 'property' } },
  room_type_id: { label: 'Room type', kind: { kind: 'ref', to: 'room_type' } },
  room_id: { label: 'Room', kind: { kind: 'ref', to: 'room' } },
  rate_plan_id: { label: 'Rate plan', kind: { kind: 'ref', to: 'rate_plan' } },
  group_id: { label: 'Group', kind: { kind: 'ref', to: 'other' } },
  group_name: { label: 'Group name', kind: { kind: 'text' } },
  channel: { label: 'Channel', kind: { kind: 'enum', values: CHANNELS } },
  customer_id: { label: 'Booked by', kind: { kind: 'customer' } },
  company_id: { label: 'Company', kind: { kind: 'customer' } },
  check_in: { label: 'Check-in', kind: { kind: 'date' } },
  check_out: { label: 'Check-out', kind: { kind: 'date' } },
  adults: { label: 'Adults', kind: { kind: 'number' } },
  children: { label: 'Children', kind: { kind: 'number' } },
  status: { label: 'Status', kind: { kind: 'enum', values: RESERVATION_STATUSES } },
  held_until: { label: 'Held until', kind: { kind: 'datetime' } },
  currency: { label: 'Currency', kind: { kind: 'text' } },
  price: { label: 'Price', kind: { kind: 'changed' } },
  total_amount: { label: 'Total', kind: { kind: 'money' } },
  deposit_amount: { label: 'Deposit', kind: { kind: 'money' } },
  cancellation_policy: { label: 'Cancellation policy', kind: { kind: 'changed' } },
  special_requests: { label: 'Requests', kind: { kind: 'text' } },
  notes: { label: 'Notes', kind: { kind: 'text' } },
  external_reference: { label: 'Reference', kind: { kind: 'text' } },
  channel_booking_id: { label: 'OTA booking', kind: { kind: 'ref', to: 'channel_booking' } },
  // A retried request's key, so a double click books once.
  idempotency_key: { label: 'Request key', kind: { kind: 'hidden' } },
  confirmed_at: { label: 'Confirmed at', kind: { kind: 'datetime' } },
  cancelled_at: { label: 'Cancelled at', kind: { kind: 'datetime' } },
  cancel_reason: { label: 'Cancellation reason', kind: { kind: 'text' } },
  archived_at: { label: 'Archived at', kind: { kind: 'datetime' } },
  created_by: { label: 'Created by', kind: { kind: 'member' } },
};

const reservationGuest: RecordFields = {
  reservation_id: { label: 'Reservation', kind: { kind: 'ref', to: 'reservation' } },
  customer_id: { label: 'Guest', kind: { kind: 'customer' } },
  is_primary: { label: 'Primary guest', kind: { kind: 'boolean' } },
};

const stay: RecordFields = {
  reservation_id: { label: 'Reservation', kind: { kind: 'ref', to: 'reservation' } },
  property_id: { label: 'Property', kind: { kind: 'ref', to: 'property' } },
  room_id: { label: 'Room', kind: { kind: 'ref', to: 'room' } },
  status: { label: 'Status', kind: { kind: 'enum', values: STAY_STATUSES } },
  checked_in_at: { label: 'Checked in', kind: { kind: 'datetime' } },
  checked_out_at: { label: 'Checked out', kind: { kind: 'datetime' } },
  checked_in_by: { label: 'Checked in by', kind: { kind: 'member' } },
  checked_out_by: { label: 'Checked out by', kind: { kind: 'member' } },
  id_verified: { label: 'ID checked', kind: { kind: 'boolean' } },
  notes: { label: 'Notes', kind: { kind: 'text' } },
};

const channelBooking: RecordFields = {
  connection_id: { label: 'Connection', kind: { kind: 'ref', to: 'other' } },
  // The channel manager's own id for the booking; the guest knows it by `ota_reference`.
  external_id: { label: 'Channel manager ID', kind: { kind: 'hidden' } },
  revision_id: { label: 'Revision', kind: { kind: 'changed' } },
  previous_applied_ids: { label: 'Earlier revisions', kind: { kind: 'hidden' } },
  revised_at: { label: 'Received', kind: { kind: 'datetime' } },
  ota: { label: 'OTA', kind: { kind: 'text' } },
  ota_reference: { label: 'Reference', kind: { kind: 'text' } },
  status: { label: 'Status', kind: { kind: 'enum', values: BOOKING_STATUSES } },
  state: { label: 'In PMS', kind: { kind: 'enum', values: BOOKING_STATES } },
  issue: { label: 'Issue', kind: { kind: 'changed' } },
  booking: { label: 'Booking details', kind: { kind: 'changed' } },
  customer_id: { label: 'Guest', kind: { kind: 'customer' } },
  applied_at: { label: 'Applied at', kind: { kind: 'datetime' } },
};

const approval: RecordFields = {
  property_id: { label: 'Property', kind: { kind: 'ref', to: 'property' } },
  kind: { label: 'Kind', kind: { kind: 'enum', values: APPROVAL_KINDS } },
  // A payment, charge, check, reservation or day close: `label` names it in words.
  record_id: { label: 'Requested record', kind: { kind: 'hidden' } },
  label: { label: 'Request', kind: { kind: 'text' } },
  amount: { label: 'Amount', kind: { kind: 'money' } },
  currency: { label: 'Currency', kind: { kind: 'text' } },
  // The call approving makes, kept to replay it.
  action: { label: 'Action', kind: { kind: 'hidden' } },
  reason: { label: 'Reason', kind: { kind: 'text' } },
  status: { label: 'Status', kind: { kind: 'enum', values: APPROVAL_STATUSES } },
  requested_by: { label: 'Requested by', kind: { kind: 'member' } },
  request_id: { label: 'Request key', kind: { kind: 'hidden' } },
  decided_by: { label: 'Decided by', kind: { kind: 'member' } },
  decided_at: { label: 'Decided', kind: { kind: 'datetime' } },
  decision_reason: { label: 'Rejection reason', kind: { kind: 'text' } },
};

/** Bookings: reservations, their guests, stays, channel bookings and approvals. */
export const BOOKING_FIELDS = {
  reservation,
  reservation_guest: reservationGuest,
  stay,
  channel_booking: channelBooking,
  approval,
} satisfies Record<string, RecordFields>;
