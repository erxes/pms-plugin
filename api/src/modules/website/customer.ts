import type { CustomerSignIn } from '@erxes/plugin-sdk';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { customers } from '#/db/schema/customers.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { inOrder } from '#/lib/sequence.ts';
import { reservationColumns } from '../reservations/model.ts';
import { Short } from '../shared.ts';
import { ByNumber, hideCoreRefusal, ownedBy, ownReservation, served } from './own.ts';
import {
  cancelOnline,
  payOnline,
  Payment,
  PublicReservation,
  shownReservation,
} from './reservations.ts';
import { guestServiceRoutes } from './services.ts';
import { guest, guestCallsCore } from './site.ts';
import { fail } from '#/errors.ts';

/** Paying or cancelling here is for bookings made online; the hotel changes the others. */
const bookedOnline = async (
  tx: Tx,
  customer: CustomerSignIn,
  number: string,
  propertyIds: string[],
) => {
  const reservation = await ownReservation(tx, customer, number);

  served(propertyIds, reservation);

  if (reservation.channel !== 'website') {
    throw fail('NOT_BOOKED_ONLINE', 'Ask the hotel to change this booking');
  }

  return reservation;
};

const me = guest()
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

const list = guest()
  .route({ method: 'GET', path: '/reservations', tags: ['Customer'] })
  // Newest stay first, 100 at a time: `offset` reaches the older ones.
  .input(
    z.object({
      limit: z.coerce.number().int().min(1).max(100).default(100),
      offset: z.coerce.number().int().min(0).max(10_000).default(0),
    }),
  )
  .output(z.array(PublicReservation))
  .handler(async ({ input, context: { tx, customer } }) => {
    const rows = await tx
      .select(reservationColumns)
      .from(reservations)
      .where(ownedBy(tx, customer.customerId))
      .orderBy(desc(reservations.checkIn), desc(reservations.number))
      .limit(input.limit)
      .offset(input.offset);

    const shown: z.infer<typeof PublicReservation>[] = [];

    await inOrder(rows, async (row) => {
      shown.push(await shownReservation(tx, customer.orgId, row));
    });

    return shown;
  });

const get = guest()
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
  .handler(({ input, context: { customer, member, propertyIds } }) =>
    payOnline(member, (tx) => bookedOnline(tx, customer, input.number, propertyIds)).catch(
      hideCoreRefusal,
    ),
  );

const cancel = guest('booking', true)
  .route({ method: 'POST', path: '/reservations/{number}/cancel', tags: ['Customer'] })
  .input(ByNumber.extend({ reason: Short.default('') }))
  .output(PublicReservation)
  .handler(async ({ input, context: { tx, customer, member, propertyIds } }) =>
    cancelOnline(
      tx,
      member,
      await bookedOnline(tx, customer, input.number, propertyIds),
      input.reason,
    ),
  );

/** `/customer`: a guest signed in through core, from the hotel's own app or site. */
export const customerRouter = {
  me,
  reservations: { list, get, pay, cancel, ...guestServiceRoutes },
};
