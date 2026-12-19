import { z } from 'zod';

/**
 * How PMS and the channel manager disagree about a booking: one side lacks it, has other dates,
 * room type or amount, or has cancelled it while the other has not.
 */
const DIFFERENCE_KINDS = [
  'missing_in_pms',
  'missing_in_channel',
  'dates',
  'room',
  'amount',
  'cancelled_in_channel',
  'cancelled_in_pms',
] as const;

/** One side's view of a booked room. */
const Side = z.object({
  checkIn: z.string(),
  checkOut: z.string(),
  roomTypeId: z.string().nullable(),
  amount: z.number(),
  currency: z.string(),
  cancelled: z.boolean(),
});

export type Side = z.infer<typeof Side>;

export const Difference = z.object({
  kind: z.enum(DIFFERENCE_KINDS),
  /** The channel manager's booking id. */
  externalId: z.string(),
  otaReference: z.string(),
  ota: z.string(),
  /** The channel manager's newest revision, to import again; null when it lacks the booking. */
  revisionId: z.string().nullable(),
  /** PMS's copy of the OTA booking, when it has one. */
  channelBookingId: z.string().nullable(),
  reservationId: z.string().nullable(),
  reservationNumber: z.string().nullable(),
  pms: Side.nullable(),
  channel: Side.nullable(),
});

export type Difference = z.infer<typeof Difference>;

export const Reconciliation = z.object({
  from: z.string(),
  to: z.string(),
  /** The channel manager's bookings arriving in the range. */
  checked: z.number(),
  differences: z.array(Difference),
});
