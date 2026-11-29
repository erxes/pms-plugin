import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { BookingIssue, ChannelBooking, channelBookings } from '#/db/schema/channelBookings.ts';
import { Reservation } from '#/modules/reservations/models/model.ts';

/** A booking an OTA sent, as PMS keeps it: its newest revision, and whether it was applied. */
export const OtaBooking = createSelectSchema(channelBookings, {
  booking: ChannelBooking,
  issue: BookingIssue.nullable(),
}).pick({
  id: true,
  connectionId: true,
  externalId: true,
  revisionId: true,
  revisedAt: true,
  ota: true,
  otaReference: true,
  status: true,
  state: true,
  issue: true,
  booking: true,
  customerId: true,
  appliedAt: true,
  createdAt: true,
  updatedAt: true,
});

/** A reservation an OTA booking made, one per room. */
const BookedRoom = Reservation.pick({
  id: true,
  number: true,
  status: true,
  roomTypeId: true,
  roomId: true,
  checkIn: true,
  checkOut: true,
  totalAmount: true,
  currency: true,
});

export const OtaBookingDetail = OtaBooking.extend({ reservations: z.array(BookedRoom) });
