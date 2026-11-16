import { z } from 'zod';
import { withOrg } from '#/db/client.ts';
import { Booking, createReservation, resolveParty } from '../reservations/create.ts';
import { isLive, loadHold, placeHold, releaseHold } from '../inventory/holds.ts';
import { NewGuest } from '../guests/link.ts';
import { loadRatePlan } from '../rates/quote.ts';
import { conflict, Day, Id, IdempotencyKey, Text } from '../shared.ts';
import { propertyFor } from './catalog.ts';
import { codeOf, rememberBooking } from './codes.ts';
import { PublicReservation, shownReservation } from './reservations.ts';
import { site, siteCallsCore } from './site.ts';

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
  live: isLive(hold),
});

/** Website keys never meet the desk's: each is stored with this prefix. */
const ownKey = (key: string) => `website:${key}`;

const createHold = siteCallsCore('booking')
  .route({ method: 'POST', path: '/holds', tags: ['Booking'] })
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
  .handler(({ input, context: { site: current, member } }) =>
    withOrg(current.orgId, async (tx) => {
      await propertyFor(tx, current, input.propertyId);

      return shownHold(
        await placeHold(tx, member, { ...input, idempotencyKey: ownKey(input.idempotencyKey) }),
      );
    }),
  );

const holdOfSite = async (
  tx: Parameters<typeof loadHold>[0],
  current: Parameters<typeof propertyFor>[1],
  id: string,
) => {
  const hold = await loadHold(tx, id);

  await propertyFor(tx, current, hold.propertyId);

  return hold;
};

const getHold = site('booking')
  .route({ method: 'GET', path: '/holds/{id}', tags: ['Booking'] })
  .input(z.object({ id: Id }))
  .output(PublicHold)
  .handler(async ({ input, context: { tx, site: current } }) =>
    shownHold(await holdOfSite(tx, current, input.id)),
  );

const releaseOwnHold = siteCallsCore('booking')
  .route({ method: 'POST', path: '/holds/{id}/release', tags: ['Booking'] })
  .input(z.object({ id: Id }))
  .output(PublicHold)
  .handler(({ input, context: { site: current, member } }) =>
    withOrg(current.orgId, async (tx) => {
      const hold = await holdOfSite(tx, current, input.id);

      if (hold.status === 'confirmed') throw conflict('This hold became a reservation');

      return shownHold(await releaseHold(tx, member, hold.id));
    }),
  );

const Guest = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().max(100).default(''),
  email: z.email().max(254),
  phone: z.union([z.string().trim().min(3).max(40), z.literal('')]).default(''),
});

const reserve = siteCallsCore('booking')
  .route({ method: 'POST', path: '/reservations', tags: ['Booking'] })
  .input(
    z.object({
      holdId: Id,
      ratePlanId: Id,
      adults: z.int().min(1).max(50).default(1),
      children: z.int().min(0).max(50).default(0),
      guest: Guest,
      specialRequests: Text.default(''),
      idempotencyKey: IdempotencyKey,
    }),
  )
  .output(PublicReservation.extend({ code: z.string() }))
  .handler(async ({ input, context: { site: current, member } }) => {
    await withOrg(current.orgId, async (tx) => {
      const hold = await holdOfSite(tx, current, input.holdId);

      if (hold.status !== 'confirmed' && !isLive(hold)) {
        throw conflict('That hold has expired or was released', { code: 'HOLD_GONE' });
      }
    });

    const party = await resolveParty(member, {
      customerId: null,
      guests: [NewGuest.parse(input.guest)],
    });

    return withOrg(current.orgId, async (tx) => {
      const hold = await holdOfSite(tx, current, input.holdId);
      const plan = await loadRatePlan(tx, input.ratePlanId);

      const reservation = await createReservation(
        tx,
        member,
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
          confirm: plan.depositPercent === 0,
          idempotencyKey: ownKey(input.idempotencyKey),
        }),
        party,
      );

      const same =
        reservation.propertyId === hold.propertyId &&
        reservation.roomTypeId === hold.roomTypeId &&
        reservation.checkIn === hold.checkIn &&
        reservation.checkOut === hold.checkOut &&
        reservation.ratePlanId === input.ratePlanId;

      if (!same) {
        throw conflict('That idempotencyKey was used for another booking', {
          code: 'IDEMPOTENCY_KEY_REUSED',
        });
      }

      await rememberBooking(tx, {
        orgId: current.orgId,
        reservationId: reservation.id,
        email: input.guest.email,
      });

      return {
        ...(await shownReservation(tx, current.orgId, reservation)),
        code: codeOf(current.orgId, reservation.id),
      };
    });
  });

export const websiteBooking = {
  holds: { create: createHold, get: getHold, release: releaseOwnHold },
  reservations: { create: reserve },
};
