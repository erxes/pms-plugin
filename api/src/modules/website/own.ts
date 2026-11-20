import type { CustomerSignIn } from '@erxes/plugin-sdk';
import { and, eq, inArray, ne, or } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { websiteBookings } from '#/db/schema/website.ts';
import { reservationColumns } from '../reservations/model.ts';
import { ORPCError } from '@orpc/server';
import { fail } from '#/errors.ts';
import { logger } from '#/logger.ts';

/** Changing a booking online is for the properties the hotel's website serves. */
export const served = (propertyIds: string[], reservation: { propertyId: string }) => {
  if (propertyIds.length && !propertyIds.includes(reservation.propertyId)) {
    throw fail('BOOKING_OFF', 'This hotel takes no online requests for this property');
  }
};

/**
 * For `.catch()` on a website or guest call that reaches core. What core refused (its code,
 * message and data: a payment gateway's own words) is logged and not passed on; the caller
 * hears to ask the hotel. The plugin's own refusals and a core that is down go on as they are.
 */
export const hideCoreRefusal = (error: unknown): never => {
  const fromCore =
    error instanceof ORPCError && !error.defined && error.status >= 400 && error.status < 500;

  if (!fromCore) throw error;

  logger.warn({ err: error }, 'core refused a website call');

  throw fail('CONTACT_HOTEL', 'This could not be done online: contact the hotel');
};

export const ByNumber = z.object({ number: z.string().trim().min(1).max(30) });

const notFound = () => fail('NOT_FOUND', 'No such booking', { record: 'booking' });

/**
 * The guest's own bookings: they are the booker, and a website booking was made while
 * they were signed in. A booking someone made with their email or phone typed in stays
 * reachable only with its code.
 */
export const ownedBy = (tx: Tx, customerId: string) =>
  and(
    eq(reservations.customerId, customerId),
    or(
      ne(reservations.channel, 'website'),
      inArray(
        reservations.id,
        tx
          .select({ id: websiteBookings.reservationId })
          .from(websiteBookings)
          .where(eq(websiteBookings.customerId, customerId)),
      ),
    ),
  );

export const ownReservation = async (
  tx: Tx,
  customer: CustomerSignIn,
  number: string,
  lock = true,
) => {
  const query = tx
    .select(reservationColumns)
    .from(reservations)
    .where(and(ownedBy(tx, customer.customerId), eq(reservations.number, number)));

  const [row] = await (lock ? query.for('update') : query);

  if (!row) throw notFound();

  return row;
};
