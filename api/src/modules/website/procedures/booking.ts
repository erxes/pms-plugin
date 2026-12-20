import { z } from 'zod';
import { type Tx, withOrg } from '#/db/client.ts';
import {
  Booking,
  createReservation,
  assertBookingPrice,
} from '#/modules/reservations/procedures/create.ts';
import { resolveParty } from '#/modules/reservations/services/party.ts';
import { loadHold, placeHold, releaseHold } from '#/modules/inventory/procedures/holds.ts';
import { NewGuest } from '#/modules/guests/link.ts';
import { Day, Id, IdempotencyKey, Text } from '#/lib/validation.ts';
import { propertyFor, roomTypeFor } from './catalog.ts';
import { codeOf, rememberBooking } from '../services/codes.ts';
import { hideCoreRefusal } from '../rules/own.ts';
import { WEBSITE_ACTOR } from '#/db/outbox.ts';
import { owedNow, PublicReservation, shownReservation } from './reservations.ts';
import { PAY_BY } from '#/db/schema/website.ts';
import { offeredTransfer, PublicBankAccount } from '#/modules/properties/rules/bankTransfer.ts';
import { type Site, site, siteCallsCore } from '../middleware/site.ts';
import { fail } from '#/lib/errors.ts';

const PublicHold = z.object({
  id: z.string(),
  propertyId: z.string(),
  roomTypeId: z.string(),
  checkIn: z.string(),
  checkOut: z.string(),
  expiresAt: z.iso.datetime(),
  live: z.boolean(),
});

const shownHold = (hold: Awaited<ReturnType<typeof loadHold>>) => ({
  ...hold,
  expiresAt: hold.expiresAt.toISOString(),
});

/** Website keys never meet the desk's: each is stored with this prefix. */
const ownKey = (key: string) => `website:${key}`;

const createHold = site('booking', true)
  .route({
    method: 'POST',
    path: '/holds',
    tags: ['Booking'],
    summary: 'Hold a room of a type for YYYY-MM-DD dates while the guest books',
  })
  .input(
    z.object({
      propertyId: Id,
      roomTypeId: Id,
      checkIn: Day,
      checkOut: Day,
      idempotencyKey: IdempotencyKey,
    }),
  )
  .output(PublicHold)
  .handler(async ({ input, context: { tx, site: current, member } }) => {
    await propertyFor(tx, current, input.propertyId);
    await roomTypeFor(tx, input.propertyId, input.roomTypeId);

    const hold = await placeHold(tx, member, {
      ...input,
      idempotencyKey: ownKey(input.idempotencyKey),
    });

    // The key's first hold is answered again only for the same room type and nights.
    const repeated =
      hold.propertyId === input.propertyId &&
      hold.roomTypeId === input.roomTypeId &&
      hold.checkIn === input.checkIn &&
      hold.checkOut === input.checkOut;

    if (!repeated) {
      throw fail('TAKEN', 'That idempotencyKey was used for another hold', {
        field: 'idempotencyKey',
      });
    }

    return shownHold(hold);
  });

const holdOfSite = async (
  tx: Parameters<typeof loadHold>[0],
  current: Parameters<typeof propertyFor>[1],
  id: string,
) => {
  const hold = await loadHold(tx, id);

  // A hold the desk placed is not the website's to read, release or book.
  if (hold.createdBy !== WEBSITE_ACTOR) throw fail('NOT_FOUND', 'No such hold', { record: 'hold' });

  await propertyFor(tx, current, hold.propertyId);

  return hold;
};

const getHold = site('booking')
  .route({
    method: 'GET',
    path: '/holds/{id}',
    tags: ['Booking'],
    summary: 'Get a hold and when it runs out',
  })
  .input(z.object({ id: Id }))
  .output(PublicHold)
  .handler(async ({ input, context: { tx, site: current } }) =>
    shownHold(await holdOfSite(tx, current, input.id)),
  );

const releaseOwnHold = site('booking', true)
  .route({
    method: 'POST',
    path: '/holds/{id}/release',
    tags: ['Booking'],
    summary: 'Release a hold the guest no longer needs',
  })
  .input(z.object({ id: Id }))
  .output(PublicHold)
  .handler(async ({ input, context: { tx, site: current, member } }) => {
    const hold = await holdOfSite(tx, current, input.id);

    if (hold.status === 'confirmed')
      throw fail('WRONG_STATUS', 'This hold became a reservation', { status: hold.status });

    return shownHold(await releaseHold(tx, member, hold.id));
  });

const Guest = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().max(100).default(''),
  email: z.email().max(254),
  phone: z.union([z.string().trim().min(3).max(40), z.literal('')]).default(''),
});

/**
 * The account a bank-transfer booking is paid to. A property that offers none refuses it, as
 * the desk refuses a method that is off.
 */
const transferAccount = async (tx: Tx, current: Site, propertyId: string) => {
  const account = await offeredTransfer(tx, await propertyFor(tx, current, propertyId));

  if (!account) {
    throw fail('METHOD_OFF', 'This property takes no bank transfers', { method: 'bank_transfer' });
  }

  return account;
};

/** What the guest transfers, where to, and the reservation number to write in the note. */
const Transfer = PublicBankAccount.extend({ amount: z.int(), reference: z.string() });

const reserve = siteCallsCore('booking')
  .route({
    method: 'POST',
    path: '/reservations',
    tags: ['Booking'],
    summary: 'Book a held room for a guest with a rate plan, to pay online or by bank transfer',
  })
  .input(
    z.object({
      holdId: Id,
      ratePlanId: Id,
      adults: z.int().min(1).max(50).default(1),
      children: z.int().min(0).max(50).default(0),
      guest: Guest,
      specialRequests: Text.default(''),
      // `bank_transfer`: the guest transfers to the property's account and staff confirm it.
      payBy: z.enum(PAY_BY).default('online'),
      idempotencyKey: IdempotencyKey,
    }),
  )
  .output(
    PublicReservation.extend({
      code: z.string(),
      // Set for a bank-transfer booking: the account, what to send and the reference.
      bankTransfer: Transfer.nullable(),
    }),
  )
  .handler(async ({ input, context: { site: current, member } }) => {
    const bookingOn = (hold: Awaited<ReturnType<typeof loadHold>>) =>
      Booking.parse({
        propertyId: hold.propertyId,
        roomTypeId: hold.roomTypeId,
        ratePlanId: input.ratePlanId,
        checkIn: hold.checkIn,
        checkOut: hold.checkOut,
        adults: input.adults,
        children: input.children,
        channel: 'website',
        specialRequests: input.specialRequests,
        holdId: hold.id,
        hold: true,
        idempotencyKey: ownKey(input.idempotencyKey),
      });

    // Checked before core is asked for a customer: a booking that cannot be made leaves none.
    await withOrg(current.orgId, async (tx) => {
      const hold = await holdOfSite(tx, current, input.holdId);

      // A repeated call: the reservation is there, and is answered below as it was made.
      if (hold.status === 'confirmed') return;

      if (input.payBy === 'bank_transfer') await transferAccount(tx, current, hold.propertyId);

      if (!hold.live) throw fail('HOLD_GONE', 'That hold has expired or was released');

      await assertBookingPrice(tx, member, bookingOn(hold));
    });

    const party = await resolveParty(member, {
      customerId: current.customer?.customerId ?? null,
      guests: [NewGuest.parse(input.guest)],
    }).catch(hideCoreRefusal);

    return withOrg(current.orgId, async (tx) => {
      const hold = await holdOfSite(tx, current, input.holdId);

      const reservation = await createReservation(
        tx,
        member,
        { ...bookingOn(hold), confirm: 'ifDepositFree' },
        party,
      );

      const used = await loadHold(tx, hold.id);

      const same =
        used.reservationId === reservation.id && reservation.ratePlanId === input.ratePlanId;

      if (!same) {
        throw fail('TAKEN', 'That idempotencyKey was used for another booking', {
          field: 'idempotencyKey',
        });
      }

      const payBy = await rememberBooking(tx, {
        orgId: current.orgId,
        reservationId: reservation.id,
        email: input.guest.email,
        customerId: current.customer?.customerId ?? null,
        payBy: input.payBy,
      });

      // Null only if the property stopped offering it since the booking was made.
      const account =
        payBy === 'bank_transfer'
          ? await offeredTransfer(tx, await propertyFor(tx, current, reservation.propertyId))
          : null;

      const bankTransfer = account && {
        ...account,
        amount: await owedNow(tx, reservation),
        reference: reservation.number,
      };

      return {
        ...(await shownReservation(tx, current.orgId, reservation)),
        code: codeOf(current.orgId, reservation.id),
        bankTransfer,
      };
    });
  });

export const websiteBooking = {
  holds: { create: createHold, get: getHold, release: releaseOwnHold },
  reservations: { create: reserve },
};
