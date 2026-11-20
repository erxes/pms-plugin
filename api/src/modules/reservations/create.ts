import { randomUUID } from 'node:crypto';
import type { PluginMember } from '@erxes/plugin-sdk';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { lockKey, type Tx, withOrg } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { CHANNELS, reservationGuests, reservations } from '#/db/schema/reservations.ts';
import { callsCore, needs, writes } from '#/orpc.ts';
import { openFolio } from '../folios/model.ts';
import { GuestRef, type Linked, resolveGuests, saveLinks } from '../guests/link.ts';
import { convertHold, holdToUse, loadHold } from '../inventory/holds.ts';
import { openProperty, rulesFor } from '../properties/properties.ts';
import { loadRatePlan, quote, type RatePlanRow } from '../rates/quote.ts';
import { nextNumber } from '../settings/settings.ts';
import { Day, Id, IdempotencyKey, Money, Short, Text } from '../shared.ts';
import {
  assertDates,
  lockReservation,
  Reservation,
  reservationColumns,
  type ReservationRow,
} from './model.ts';
import { assertPlaceFree, confirmReservation, payloadOf, type Place, placeOf } from './place.ts';
import { fail, found } from '#/errors.ts';

export const Booking = z.object({
  propertyId: Id,
  roomTypeId: Id,
  ratePlanId: Id,
  roomId: Id.nullable().default(null),
  checkIn: Day,
  checkOut: Day,
  adults: z.int().min(1).max(50).default(1),
  children: z.int().min(0).max(50).default(0),
  channel: z.enum(CHANNELS).default('direct'),
  discount: Money.default(0),
  groupId: Id.nullable().default(null),
  groupName: Short.default(''),
  specialRequests: Text.default(''),
  notes: Text.default(''),
  externalReference: Short.nullable().default(null),
  holdId: Id.optional(),
  hold: z.boolean().default(true),
  confirm: z.boolean().default(false),
  idempotencyKey: IdempotencyKey.optional(),
});

type Booking = z.infer<typeof Booking>;

const People = z.object({
  customerId: Id.nullable().default(null),
  guests: z.array(GuestRef).max(20).default([]),
});

const CreateInput = Booking.extend(People.shape);

export interface Party {
  booker: Linked | null;
  guests: Linked[];
}

export const resolveParty = async (
  member: PluginMember,
  people: z.infer<typeof People>,
): Promise<Party> => {
  const guests = await resolveGuests(member, people.guests);

  const [named] = people.customerId
    ? await resolveGuests(member, [{ customerId: people.customerId }])
    : [];

  return { booker: named ?? guests[0] ?? null, guests };
};

export const linkGuests = async (
  tx: Tx,
  member: PluginMember,
  party: { reservationId: string; guests: Linked[]; hasPrimary: boolean },
) => {
  if (!party.guests.length) return;

  await saveLinks(tx, member.orgId, party.guests);
  await tx
    .insert(reservationGuests)
    .values(
      party.guests.map(({ customerId }, index) => ({
        orgId: member.orgId,
        reservationId: party.reservationId,
        customerId,
        isPrimary: !party.hasPrimary && index === 0,
      })),
    )
    .onConflictDoNothing();
};

const assertOnSale = (propertyId: string, place: Place, plan: RatePlanRow) => {
  if (place.booked.status !== 'active')
    throw fail('WRONG_STATUS', `${place.booked.name} is not sold`, { status: place.booked.status });

  if (plan.propertyId !== propertyId)
    throw fail('WRONG_PROPERTY', 'That rate plan is in another property', { field: 'ratePlanId' });

  if (plan.status !== 'active') {
    throw fail('WRONG_STATUS', `${plan.name} is not active`, { status: plan.status });
  }
};

const announce = (tx: Tx, member: PluginMember, reservation: ReservationRow) =>
  publishEvent(tx, {
    orgId: member.orgId,
    type: 'pms.reservation.created',
    entityType: 'reservation',
    entityId: reservation.id,
    customerId: reservation.customerId,
    payload: {
      ...payloadOf(reservation),
      heldUntil: reservation.heldUntil?.toISOString() ?? null,
    },
    summary: `Reservation ${reservation.number}, ${reservation.checkIn} to ${reservation.checkOut}`,
    actorUserId: member.userId,
  });

type Sold = { property: Awaited<ReturnType<typeof openProperty>>; place: Place };

/** The rate plan and the hotel's rules for a booking that is on sale and in dates. */
const termsOf = async (tx: Tx, member: PluginMember, input: Booking, { property, place }: Sold) => {
  const plan = await loadRatePlan(tx, input.ratePlanId);
  const rules = await rulesFor(tx, member, property);

  assertOnSale(property.id, place, plan);
  assertDates(input, rules.today);

  return { plan, rules };
};

/**
 * What a booking would cost and ask as a deposit, refusing what `createReservation` would
 * refuse before it looks at who is booking. Writes nothing: for callers that must reach core
 * (to make a customer) only for a booking that can be made.
 */
export const priceBooking = async (tx: Tx, member: PluginMember, input: Booking) => {
  const property = await openProperty(tx, input.propertyId);
  const place = await placeOf(tx, input);
  const { plan, rules } = await termsOf(tx, member, input, { property, place });
  const price = await quote(tx, { ...input, plan, roomType: place.booked, ...rules });

  return { total: price.total, deposit: depositOf(price.total, plan) };
};

const depositOf = (total: number, plan: RatePlanRow) =>
  Math.round((total * plan.depositPercent) / 100);

export const createReservation = async (
  tx: Tx,
  member: PluginMember,
  input: Booking,
  party: Party,
) => {
  if (input.idempotencyKey) await lockKey(tx, member.orgId, input.idempotencyKey);

  const property = await openProperty(tx, input.propertyId);
  const place = await placeOf(tx, input);

  if (input.idempotencyKey) {
    const [same] = await tx
      .select(reservationColumns)
      .from(reservations)
      .where(eq(reservations.idempotencyKey, input.idempotencyKey));

    if (same) return same;
  }

  const { plan, rules } = await termsOf(tx, member, input, { property, place });

  if (input.discount) needs(member, PERMISSIONS.priceOverride, 'give a discount');

  if (input.confirm) needs(member, PERMISSIONS.reservationConfirm, 'confirm a reservation');

  const hold = input.holdId ? await holdToUse(tx, input.holdId, input) : null;
  const keeps = input.hold || input.confirm || hold !== null;

  if (keeps) await assertPlaceFree(tx, { ...input, exceptHoldId: hold?.id }, place);

  const price = await quote(tx, { ...input, plan, roomType: place.booked, ...rules });

  if (party.booker) await saveLinks(tx, member.orgId, [party.booker]);

  const [saved] = await tx
    .insert(reservations)
    .values({
      ...input,
      customerId: party.booker?.customerId ?? null,
      orgId: member.orgId,
      number: await nextNumber(tx, member.orgId, 'reservation'),
      heldUntil: keeps ? sql`now() + make_interval(mins => ${rules.holdMinutes})` : null,
      currency: property.currency,
      price,
      totalAmount: price.total,
      depositAmount: depositOf(price.total, plan),
      cancellationPolicy: plan.cancellationPolicy.length
        ? plan.cancellationPolicy
        : rules.cancellationPolicy,
      createdBy: member.userId,
    })
    .returning(reservationColumns);

  const reservation = found(saved, 'reservation');

  await linkGuests(tx, member, {
    reservationId: reservation.id,
    guests: party.guests,
    hasPrimary: false,
  });
  await openFolio(tx, member, reservation);

  if (hold) {
    await convertHold(tx, member, {
      hold,
      reservationId: reservation.id,
      number: reservation.number,
    });
  }

  await announce(tx, member, reservation);

  return input.confirm ? confirmReservation(tx, member, { reservation, place }) : reservation;
};

const create = callsCore(PERMISSIONS.reservationManage)
  .input(CreateInput)
  .output(Reservation)
  .handler(async ({ input: { customerId, guests, ...booking }, context: { member } }) => {
    const party = await resolveParty(member, { customerId, guests });

    return withOrg(member.orgId, (tx) => createReservation(tx, member, booking, party));
  });

const duplicate = writes(PERMISSIONS.reservationManage)
  .input(z.object({ id: Id, groupName: Short.optional() }))
  .output(Reservation)
  .handler(async ({ input, context: { tx, member } }) => {
    const original = await lockReservation(tx, input.id);
    const groupId = original.groupId ?? randomUUID();
    const groupName = input.groupName ?? (original.groupName || `Group ${original.number}`);

    await tx
      .update(reservations)
      .set({ groupId, groupName })
      .where(eq(reservations.id, original.id));

    return createReservation(
      tx,
      member,
      Booking.parse({
        propertyId: original.propertyId,
        roomTypeId: original.roomTypeId,
        ratePlanId: original.ratePlanId,
        checkIn: original.checkIn,
        checkOut: original.checkOut,
        adults: original.adults,
        children: original.children,
        groupId,
        groupName,
      }),
      {
        booker: original.customerId
          ? { customerId: original.customerId, customer: null, own: {} }
          : null,
        guests: [],
      },
    );
  });

const confirmHold = callsCore(PERMISSIONS.reservationConfirm)
  .input(
    CreateInput.omit({
      propertyId: true,
      roomTypeId: true,
      checkIn: true,
      checkOut: true,
      holdId: true,
      hold: true,
      confirm: true,
    }).extend({ id: Id }),
  )
  .output(Reservation)
  .handler(async ({ input: { id, customerId, guests, ...booking }, context: { member } }) => {
    needs(member, PERMISSIONS.reservationManage, 'make a reservation');

    const party = await resolveParty(member, { customerId, guests });

    return withOrg(member.orgId, async (tx) => {
      const hold = await loadHold(tx, id);

      return createReservation(
        tx,
        member,
        {
          ...booking,
          propertyId: hold.propertyId,
          roomTypeId: hold.roomTypeId,
          checkIn: hold.checkIn,
          checkOut: hold.checkOut,
          holdId: hold.id,
          hold: true,
          confirm: true,
        },
        party,
      );
    });
  });

export const createProcedures = { create, duplicate };

export const holdConfirmProcedures = { confirm: confirmHold };
