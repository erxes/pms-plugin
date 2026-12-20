import type { CustomerSignIn } from '@erxes/plugin-sdk';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { customers } from '#/db/schema/customers.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { inOrder } from '#/lib/sequence.ts';
import { reservationColumns } from '#/modules/reservations/models/model.ts';
import { Short } from '#/lib/validation.ts';
import { ByNumber, ownedBy, ownReservation } from '../rules/own.ts';
import {
  cancelOnline,
  payOnline,
  Payment,
  PublicReservation,
  shownReservation,
} from './reservations.ts';
import { guestServiceRoutes } from './services.ts';
import { guest, guestCallsCore } from '../middleware/site.ts';
import { fail } from '#/lib/errors.ts';

/** Paying or cancelling here is for bookings made online; the hotel changes the others. */
const bookedOnline = async (
  tx: Tx,
  customer: CustomerSignIn,
  propertyId: string,
  number: string,
) => {
  const reservation = await ownReservation(tx, customer, propertyId, number);

  if (reservation.channel !== 'website') {
    throw fail('NOT_BOOKED_ONLINE', 'Ask the hotel to change this booking');
  }

  return reservation;
};

const me = guest()
  .route({
    method: 'GET',
    path: '/me',
    tags: ['Customer'],
    summary: "Get the signed-in guest's name, email and phone",
  })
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
  .route({
    method: 'GET',
    path: '/me/reservations',
    tags: ['Customer'],
    summary: "List the signed-in guest's bookings",
  })
  // Newest stay first, 100 at a time: `offset` reaches the older ones.
  .input(
    z.object({
      limit: z.coerce.number().int().min(1).max(100).default(100),
      offset: z.coerce.number().int().min(0).max(10_000).default(0),
    }),
  )
  .output(z.array(PublicReservation))
  .handler(async ({ input, context: { tx, customer, propertyId } }) => {
    const rows = await tx
      .select(reservationColumns)
      .from(reservations)
      .where(ownedBy(tx, customer.customerId, propertyId))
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
  .route({
    method: 'GET',
    path: '/me/reservations/{number}',
    tags: ['Customer'],
    summary: "Get one of the signed-in guest's bookings by its number",
  })
  .input(ByNumber)
  .output(PublicReservation)
  .handler(async ({ input, context: { tx, customer, propertyId } }) =>
    shownReservation(
      tx,
      customer.orgId,
      await ownReservation(tx, customer, propertyId, input.number, false),
    ),
  );

const pay = guestCallsCore('booking')
  .route({
    method: 'POST',
    path: '/me/reservations/{number}/pay',
    tags: ['Customer'],
    summary: "Get a payment invoice (QR code or links) for what the guest's booking still owes",
  })
  .input(ByNumber)
  .output(Payment)
  .handler(({ input, context: { customer, member, propertyId } }) =>
    payOnline(member, (tx) => bookedOnline(tx, customer, propertyId, input.number)),
  );

const cancel = guest('booking', true)
  .route({
    method: 'POST',
    path: '/me/reservations/{number}/cancel',
    tags: ['Customer'],
    summary: "Cancel the signed-in guest's booking, charging what its rate plan says",
  })
  .input(ByNumber.extend({ reason: Short.default('') }))
  .output(PublicReservation)
  .handler(async ({ input, context: { tx, customer, member, propertyId } }) =>
    cancelOnline(
      tx,
      member,
      await bookedOnline(tx, customer, propertyId, input.number),
      input.reason,
    ),
  );

/** `/portal/v1/me`: the signed-in guest's own, from the hotel's own app, site or server. */
export const meRouter = {
  me,
  reservations: { list, get, pay, cancel, ...guestServiceRoutes },
};
