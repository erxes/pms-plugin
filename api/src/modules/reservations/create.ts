import { randomUUID } from 'node:crypto';
import type { PluginMember } from '@erxes/plugin-sdk';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { CHANNELS, reservationGuests, reservations } from '#/db/schema/reservations.ts';
import { inOrder } from '#/lib/sequence.ts';
import { needs, writes } from '#/orpc.ts';
import { openFolio } from '../folios/model.ts';
import { createGuest, GuestInput, loadGuest } from '../guests/guests.ts';
import { convertHold, holdToUse, loadHold } from '../inventory/holds.ts';
import { openProperty, rulesFor } from '../properties/properties.ts';
import { loadRatePlan, quote, type RatePlanRow } from '../rates/quote.ts';
import { nextNumber } from '../settings/settings.ts';
import {
  conflict,
  Day,
  Email,
  found,
  Id,
  IdempotencyKey,
  invalid,
  Money,
  Short,
  Text,
} from '../shared.ts';
import {
  assertDates,
  lockReservation,
  Reservation,
  reservationColumns,
  type ReservationRow,
} from './model.ts';
import { assertPlaceFree, confirmReservation, payloadOf, type Place, placeOf } from './place.ts';

const GuestRef = z.union([z.object({ guestId: Id }), GuestInput]);

type GuestRef = z.infer<typeof GuestRef>;

export const CreateInput = z.object({
  propertyId: Id,
  roomTypeId: Id,
  ratePlanId: Id,
  roomId: Id.nullable().default(null),
  checkIn: Day,
  checkOut: Day,
  adults: z.int().min(1).max(50).default(1),
  children: z.int().min(0).max(50).default(0),
  channel: z.enum(CHANNELS).default('direct'),
  customerId: Id.nullable().default(null),
  contactName: Short.default(''),
  contactEmail: Email.default(''),
  contactPhone: Short.default(''),
  guests: z.array(GuestRef).max(20).default([]),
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

export type CreateInput = z.infer<typeof CreateInput>;

export const linkGuests = async (
  tx: Tx,
  member: PluginMember,
  party: { reservationId: string; guests: GuestRef[]; hasPrimary: boolean },
) => {
  const ids: string[] = [];

  await inOrder(party.guests, async (ref) => {
    const guest =
      'guestId' in ref ? await loadGuest(tx, ref.guestId) : await createGuest(tx, member, ref);

    if (!ids.includes(guest.id)) ids.push(guest.id);
  });

  if (!ids.length) return;

  await tx
    .insert(reservationGuests)
    .values(
      ids.map((guestId, index) => ({
        orgId: member.orgId,
        reservationId: party.reservationId,
        guestId,
        isPrimary: !party.hasPrimary && index === 0,
      })),
    )
    .onConflictDoNothing();
};

const assertOnSale = (propertyId: string, place: Place, plan: RatePlanRow) => {
  if (place.booked.status !== 'active') throw conflict(`${place.booked.name} is not sold`);

  if (plan.propertyId !== propertyId) throw invalid('That rate plan is in another property');

  if (plan.status !== 'active') {
    throw conflict(`${plan.name} is not active`, { code: 'RATE_PLAN_INACTIVE' });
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

export const createReservation = async (tx: Tx, member: PluginMember, input: CreateInput) => {
  const property = await openProperty(tx, input.propertyId);
  const place = await placeOf(tx, input);

  if (input.idempotencyKey) {
    const [same] = await tx
      .select(reservationColumns)
      .from(reservations)
      .where(eq(reservations.idempotencyKey, input.idempotencyKey));

    if (same) return same;
  }

  const plan = await loadRatePlan(tx, input.ratePlanId);
  const rules = await rulesFor(tx, member, property);

  assertOnSale(property.id, place, plan);
  assertDates(input, rules.today);

  if (input.discount) needs(member, PERMISSIONS.priceOverride, 'give a discount');

  if (input.confirm) needs(member, PERMISSIONS.reservationConfirm, 'confirm a reservation');

  const hold = input.holdId ? await holdToUse(tx, input.holdId, input) : null;
  const keeps = input.hold || input.confirm || hold !== null;

  if (keeps) await assertPlaceFree(tx, { ...input, exceptHoldId: hold?.id }, place);

  const price = await quote(tx, { ...input, plan, roomType: place.booked, ...rules });
  const { guests, ...fields } = input;

  const [saved] = await tx
    .insert(reservations)
    .values({
      ...fields,
      orgId: member.orgId,
      number: await nextNumber(tx, member.orgId, 'reservation'),
      heldUntil: keeps ? sql`now() + make_interval(mins => ${rules.holdMinutes})` : null,
      currency: property.currency,
      price,
      totalAmount: price.total,
      depositAmount: Math.round((price.total * plan.depositPercent) / 100),
      cancellationPolicy: plan.cancellationPolicy.length
        ? plan.cancellationPolicy
        : rules.cancellationPolicy,
      createdBy: member.userId,
    })
    .returning(reservationColumns);

  const reservation = found(saved, 'The reservation was not saved');

  await linkGuests(tx, member, { reservationId: reservation.id, guests, hasPrimary: false });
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

const create = writes(PERMISSIONS.reservationManage)
  .input(CreateInput)
  .output(Reservation)
  .handler(async ({ input, context: { tx, member } }) => createReservation(tx, member, input));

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
      CreateInput.parse({
        propertyId: original.propertyId,
        roomTypeId: original.roomTypeId,
        ratePlanId: original.ratePlanId,
        checkIn: original.checkIn,
        checkOut: original.checkOut,
        adults: original.adults,
        children: original.children,
        channel: original.channel,
        customerId: original.customerId,
        contactName: original.contactName,
        contactEmail: original.contactEmail,
        contactPhone: original.contactPhone,
        groupId,
        groupName,
      }),
    );
  });

const confirmHold = writes(PERMISSIONS.reservationConfirm)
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
  .handler(async ({ input: { id, ...booking }, context: { tx, member } }) => {
    needs(member, PERMISSIONS.reservationManage, 'make a reservation');

    const hold = await loadHold(tx, id);

    return createReservation(tx, member, {
      ...booking,
      propertyId: hold.propertyId,
      roomTypeId: hold.roomTypeId,
      checkIn: hold.checkIn,
      checkOut: hold.checkOut,
      holdId: hold.id,
      hold: true,
      confirm: true,
    });
  });

export const createProcedures = { create, duplicate };

export const holdConfirmProcedures = { confirm: confirmHold };
