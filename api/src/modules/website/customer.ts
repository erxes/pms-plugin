import type { CustomerSignIn } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { and, desc, eq, inArray, ne, or } from 'drizzle-orm';
import { z } from 'zod';
import { type Tx, withOrg } from '#/db/client.ts';
import { customers } from '#/db/schema/customers.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { websiteBookings } from '#/db/schema/website.ts';
import { inOrder } from '#/lib/sequence.ts';
import { reservationColumns } from '../reservations/model.ts';
import { conflict, Short } from '../shared.ts';
import {
  cancelOnline,
  payOnline,
  Payment,
  PublicReservation,
  shownReservation,
} from './reservations.ts';
import { guest, guestCallsCore } from './site.ts';

const ByNumber = z.object({ number: z.string().trim().min(1).max(30) });

const notFound = () => new ORPCError('NOT_FOUND', { message: 'No such booking' });

/**
 * The guest's own bookings: they are the booker, and a website booking was made while
 * they were signed in. A booking someone made with their email or phone typed in stays
 * reachable only with its code.
 */
const ownedBy = (tx: Tx, customerId: string) =>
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

const ownReservation = async (tx: Tx, customer: CustomerSignIn, number: string, lock = true) => {
  const query = tx
    .select(reservationColumns)
    .from(reservations)
    .where(and(ownedBy(tx, customer.customerId), eq(reservations.number, number)));

  const [row] = await (lock ? query.for('update') : query);

  if (!row) throw notFound();

  return row;
};

/** Paying or cancelling here is for bookings made online; the hotel changes the others. */
const bookedOnline = async (tx: Tx, customer: CustomerSignIn, number: string) => {
  const reservation = await ownReservation(tx, customer, number);

  if (reservation.channel !== 'website') {
    throw conflict('Ask the hotel to change this booking', { code: 'NOT_BOOKED_ONLINE' });
  }

  return reservation;
};

const me = guest
  .route({ method: 'GET', path: '/me', tags: ['Customer'] })
  .output(
    z.object({
      id: z.string(),
      name: z.string(),
      email: z.string().nullable(),
      phone: z.string().nullable(),
    }),
  )
  .handler(async ({ context: { tx, customer } }) => {
    const [row] = await tx
      .select({ name: customers.name, email: customers.email, phone: customers.phone })
      .from(customers)
      .where(eq(customers.customerId, customer.customerId));

    return { id: customer.customerId, ...(row ?? { name: '', email: null, phone: null }) };
  });

const list = guest
  .route({ method: 'GET', path: '/reservations', tags: ['Customer'] })
  .output(z.array(PublicReservation))
  .handler(async ({ context: { tx, customer } }) => {
    const rows = await tx
      .select(reservationColumns)
      .from(reservations)
      .where(ownedBy(tx, customer.customerId))
      .orderBy(desc(reservations.checkIn), desc(reservations.number))
      .limit(100);

    const shown: z.infer<typeof PublicReservation>[] = [];

    await inOrder(rows, async (row) => {
      shown.push(await shownReservation(tx, customer.orgId, row));
    });

    return shown;
  });

const get = guest
  .route({ method: 'GET', path: '/reservations/{number}', tags: ['Customer'] })
  .input(ByNumber)
  .output(PublicReservation)
  .handler(async ({ input, context: { tx, customer } }) =>
    shownReservation(tx, customer.orgId, await ownReservation(tx, customer, input.number, false)),
  );

const pay = guestCallsCore
  .route({ method: 'POST', path: '/reservations/{number}/pay', tags: ['Customer'] })
  .input(ByNumber)
  .output(Payment)
  .handler(({ input, context: { customer, member } }) =>
    withOrg(customer.orgId, async (tx) =>
      payOnline(tx, member, await bookedOnline(tx, customer, input.number)),
    ),
  );

const cancel = guestCallsCore
  .route({ method: 'POST', path: '/reservations/{number}/cancel', tags: ['Customer'] })
  .input(ByNumber.extend({ reason: Short.default('') }))
  .output(PublicReservation)
  .handler(({ input, context: { customer, member } }) =>
    withOrg(customer.orgId, async (tx) =>
      cancelOnline(tx, member, await bookedOnline(tx, customer, input.number), input.reason),
    ),
  );

/** `/customer`: a guest signed in through core, from the hotel's own app or site. */
export const customerRouter = { me, reservations: { list, get, pay, cancel } };
