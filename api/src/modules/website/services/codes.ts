import { createHash, createHmac } from 'node:crypto';
import { z } from 'zod';
import { config } from '#/config.ts';
import type { Tx } from '#/db/client.ts';
import { type PAY_BY, websiteBookings } from '#/db/schema/website.ts';
import { found } from '#/lib/errors.ts';

/** The same booking always gets the same code, so a repeated call can answer it again. */
export const codeOf = (orgId: string, reservationId: string) =>
  BigInt(
    `0x${createHmac('sha256', config.pluginSecret).update(`booking:${orgId}:${reservationId}`).digest('hex').slice(0, 16)}`,
  )
    .toString(36)
    .toUpperCase()
    .padStart(12, '0')
    .slice(-12);

export const hashOf = (code: string) => createHash('sha256').update(code).digest('hex');

export const BookingCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[0-9A-Z]{12}$/, 'the 12-letter booking code');

/**
 * Keeps the hash of the code the guest was just given. A repeated create call after the
 * plugin's secret changed gives a new code, so the hash follows it: the code in hand works.
 * Answers how the guest pays, as the first call said.
 */
export const rememberBooking = async (
  tx: Tx,
  booking: {
    orgId: string;
    reservationId: string;
    email: string;
    customerId: string | null;
    payBy: (typeof PAY_BY)[number];
  },
) => {
  const codeHash = hashOf(codeOf(booking.orgId, booking.reservationId));

  const [kept] = await tx
    .insert(websiteBookings)
    .values({
      orgId: booking.orgId,
      reservationId: booking.reservationId,
      codeHash,
      email: booking.email.trim().toLowerCase(),
      customerId: booking.customerId,
      payBy: booking.payBy,
    })
    .onConflictDoUpdate({
      target: [websiteBookings.orgId, websiteBookings.reservationId],
      set: { codeHash },
    })
    .returning({ payBy: websiteBookings.payBy });

  return found(kept, 'booking').payBy;
};
