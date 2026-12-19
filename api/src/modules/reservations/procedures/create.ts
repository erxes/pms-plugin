import { assertWithinLimit } from '#/modules/approvals/services/gate.ts';
import { randomUUID } from 'node:crypto';
import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { lockKey, type Tx, withOrg } from '#/db/client.ts';
import { CHANNELS, reservations } from '#/db/schema/reservations.ts';
import { callsCore, needs, writes } from '#/orpc.ts';
import { inProperty, ofRecord, Within } from '#/modules/access/scope.ts';
import { openFolio } from '#/modules/folios/models/model.ts';
import { saveLinks } from '#/modules/guests/link.ts';
import { NoteText } from '#/modules/notes/models/model.ts';
import { addTypedNote } from '#/modules/notes/services/notes.ts';
import { convertHold, holdToUse, loadHold } from '#/modules/inventory/procedures/holds.ts';
import { openProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import {
  baseNights,
  loadRatePlan,
  quote,
  type RatePlanRow,
} from '#/modules/rates/services/quote.ts';
import { nextReservationNumber } from '../services/number.ts';
import { Day, Id, IdempotencyKey, Money, Short, Text } from '#/lib/validation.ts';
import { assertDates, lockReservation, Reservation, reservationColumns } from '../models/model.ts';
import {
  announceCreated,
  assertPlaceFree,
  confirmReservation,
  type Place,
  placeOf,
} from '../services/place.ts';
import { fail, found } from '#/lib/errors.ts';
import { linkGuests, type Party, People, resolveParty } from '../services/party.ts';
import { depositOf } from '../rules/deposit.ts';
import { assertPlanRoom } from '#/modules/access/services/limits.ts';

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
  /** The core company the booking is for; null when an individual books. */
  companyId: Id.nullable().default(null),
  specialRequests: Text.default(''),
  /** The first staff note on the reservation; later ones go through `note.add`. */
  notes: NoteText.default(''),
  externalReference: Short.nullable().default(null),
  holdId: Id.optional(),
  hold: z.boolean().default(true),
  confirm: z.boolean().default(false),
  idempotencyKey: IdempotencyKey.optional(),
});

type Booking = Omit<z.infer<typeof Booking>, 'confirm'> & {
  /** Website bookings confirm against the deposit actually saved. */
  confirm: boolean | 'ifDepositFree';
};

const CreateInput = Booking.extend(People.shape);

/**
 * A group's id is unique only within its property, so a booking may not join a group of another
 * property: two properties sharing one id would make one group of them.
 */
const assertGroupHere = async (tx: Tx, { propertyId, groupId }: Booking) => {
  if (!groupId) return;

  const [elsewhere] = await tx
    .select({ id: reservations.id })
    .from(reservations)
    .where(and(eq(reservations.groupId, groupId), ne(reservations.propertyId, propertyId)))
    .limit(1);

  if (elsewhere)
    throw fail('WRONG_PROPERTY', 'That group is in another property', { field: 'groupId' });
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

type Sold = { property: Awaited<ReturnType<typeof openProperty>>; place: Place };

/** The rate plan and the hotel's rules for a booking that is on sale and in dates. */
const termsOf = async (tx: Tx, member: PluginMember, input: Booking, { property, place }: Sold) => {
  const plan = await loadRatePlan(tx, input.ratePlanId);
  const rules = await rulesFor(tx, property);

  assertOnSale(property.id, place, plan);
  assertDates(input, rules.today);

  return { plan, rules };
};

/**
 * Refuse an unpriced stay before the website creates its customer in core.
 */
export const assertBookingPrice = async (tx: Tx, member: PluginMember, input: Booking) => {
  const property = await openProperty(tx, input.propertyId);
  const place = await placeOf(tx, input);
  const { plan, rules } = await termsOf(tx, member, input, { property, place });
  await baseNights(tx, { ...input, plan, roomType: place.booked, ...rules });
};

/**
 * The reservation `input`'s idempotency key already booked. Keys are per property: the same key
 * at another property books its own reservation.
 */
const sameBooking = async (tx: Tx, input: Booking) => {
  if (!input.idempotencyKey) return undefined;

  const [same] = await tx
    .select(reservationColumns)
    .from(reservations)
    .where(
      and(
        eq(reservations.propertyId, input.propertyId),
        eq(reservations.idempotencyKey, input.idempotencyKey),
      ),
    );

  return same;
};

export const createReservation = async (
  tx: Tx,
  member: PluginMember,
  input: Booking,
  party: Party,
  options: { heldUntil?: Date } = {},
) => {
  if (input.idempotencyKey) await lockKey(tx, member.orgId, input.idempotencyKey);

  const property = await openProperty(tx, input.propertyId);
  const place = await placeOf(tx, input);

  await assertGroupHere(tx, input);

  const same = await sameBooking(tx, input);

  if (same) return same;

  await assertPlanRoom(tx, member, 'reservation');

  const { plan, rules } = await termsOf(tx, member, input, { property, place });

  if (input.discount) {
    needs(member, PERMISSIONS.priceOverride, 'give a discount');
    await assertWithinLimit(tx, input.propertyId, input.discount);
  }

  if (input.confirm !== false)
    needs(member, PERMISSIONS.reservationConfirm, 'confirm a reservation');

  const hold = input.holdId ? await holdToUse(tx, input.holdId, input) : null;
  const keeps = input.hold || input.confirm !== false || hold !== null;

  if (keeps) await assertPlaceFree(tx, { ...input, exceptHoldId: hold?.id }, place);

  const price = await quote(tx, {
    ...input,
    plan,
    roomType: place.booked,
    ...rules,
    booker: { orgId: member.orgId, customerId: party.booker?.customerId ?? null },
  });

  if (party.booker) await saveLinks(tx, member.orgId, [party.booker]);

  const { notes, ...booking } = input;

  const [saved] = await tx
    .insert(reservations)
    .values({
      ...booking,
      customerId: party.booker?.customerId ?? null,
      orgId: member.orgId,
      number: await nextReservationNumber(tx, input),
      heldUntil: keeps
        ? (options.heldUntil ?? sql`now() + make_interval(mins => ${rules.holdMinutes})`)
        : null,
      currency: property.currency,
      price,
      totalAmount: price.total,
      depositAmount: depositOf(price.total, plan.depositPercent),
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
  await openFolio(tx, member, reservation, reservation.id);
  await addTypedNote(tx, member, { type: 'reservation', id: reservation.id }, notes);

  if (hold) {
    await convertHold(tx, member, {
      hold,
      reservationId: reservation.id,
      number: reservation.number,
    });
  }

  await announceCreated(tx, member, reservation);

  const confirm =
    input.confirm === true ||
    (input.confirm === 'ifDepositFree' && reservation.depositAmount === 0);

  return confirm ? confirmReservation(tx, member, { reservation, place }) : reservation;
};

const create = callsCore(PERMISSIONS.reservationManage)
  .use(inProperty())
  .route({
    summary:
      'Book a room type and rate plan for YYYY-MM-DD dates, held or confirmed; creates new guests in core',
  })
  .input(CreateInput)
  .output(Reservation)
  .handler(async ({ input: { customerId, guests, ...booking }, context: { member } }) => {
    const party = await resolveParty(member, { customerId, guests });

    return withOrg(member.orgId, (tx) => createReservation(tx, member, booking, party));
  });

const duplicate = writes(PERMISSIONS.reservationManage)
  .use(ofRecord('reservation'))
  .route({
    summary:
      'Copy a reservation into a new held one with the same room type, plan, dates and party, in one group',
  })
  .input(Within.extend({ id: Id, groupName: Short.optional() }))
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
        companyId: original.companyId,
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
  .use(ofRecord('hold'))
  .route({
    summary:
      'Turn an inventory hold into a confirmed reservation for its room type and dates; creates new guests in core',
  })
  .input(
    CreateInput.omit({
      propertyId: true,
      roomTypeId: true,
      checkIn: true,
      checkOut: true,
      holdId: true,
      hold: true,
      confirm: true,
    })
      .extend(Within.shape)
      .extend({ id: Id }),
  )
  .output(Reservation)
  .handler(
    async ({
      input: { id, propertyId: _property, customerId, guests, ...booking },
      context: { member },
    }) => {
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
    },
  );

export const createProcedures = { create, duplicate };

export const holdConfirmProcedures = { confirm: confirmHold };
