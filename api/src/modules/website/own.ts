import type { CustomerSignIn } from '@erxes/plugin-sdk';
import { and, eq, inArray, ne, or } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { websiteBookings } from '#/db/schema/website.ts';
import { reservationColumns } from '../reservations/model.ts';
import { fail } from '#/errors.ts';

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
