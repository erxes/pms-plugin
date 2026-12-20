import type { RecordFields } from './types.ts';

/** Bookings: reservations, their guests, stays, channel bookings and approvals. */
export const BOOKING_FIELDS = {
  reservation: {},
  reservation_guest: {},
  stay: {},
  channel_booking: {},
  approval: {},
} satisfies Record<string, RecordFields>;
