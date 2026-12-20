import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { CHANNELS, reservations } from '#/db/schema/reservations.ts';
import { needs, writes } from '#/orpc.ts';
import { ofRecord, Within } from '#/modules/access/scope.ts';
import { assertRoomFree } from '#/modules/inventory/availability.ts';
import { loadProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import { loadRatePlan, quote } from '#/modules/rates/services/quote.ts';
import {
  changesSomething,
  Day,
  Id,
  Money,
  NOTHING_TO_CHANGE,
  Short,
  Text,
} from '#/lib/validation.ts';
import {
  assertBefore,
  assertDates,
  databaseNow,
  keepsItsRoom,
  lockReservation,
  Reservation,
  reservationColumns,
  type ReservationRow,
} from '../models/model.ts';
import { announceUpdated, assertPlaceFree, placeOf } from '../services/place.ts';
import { chargeShortening } from '../services/shorten.ts';
import { fail, found } from '#/lib/errors.ts';
import { depositOf } from '../rules/deposit.ts';
import { assertWithinLimit } from '#/modules/approvals/services/gate.ts';
import { reservationChange } from '#/manifest/summaries.ts';

const ModifyInput = z.object({
  id: Id,
  checkIn: Day.optional(),
  checkOut: Day.optional(),
  adults: z.int().min(1).max(50).optional(),
  children: z.int().min(0).max(50).optional(),
  roomTypeId: Id.optional(),
  /** Moves the booking to this room in the same change, as the calendar does when dragged. */
  roomId: Id.nullable().optional(),
  ratePlanId: Id.optional(),
  discount: Money.optional(),
  channel: z.enum(CHANNELS).optional(),
  groupName: Short.optional(),
  companyId: Id.nullable().optional(),
  specialRequests: Text.optional(),
  externalReference: Short.nullable().optional(),
  waiveFee: z.boolean().default(false),
});

export const ApprovedStay = ModifyInput.pick({
  checkIn: true,
  checkOut: true,
  roomTypeId: true,
  ratePlanId: true,
  adults: true,
  children: true,
  waiveFee: true,
});

type Changes = Omit<z.infer<typeof ModifyInput>, 'id' | 'waiveFee'>;

const STAY_FIELDS = [
  'checkIn',
  'checkOut',
  'adults',
  'children',
  'roomTypeId',
  'roomId',
  'ratePlanId',
] as const;

const restay = async (
  tx: Tx,
  member: PluginMember,
  before: ReservationRow,
  { waiveFee, approved = false, ...changes }: Changes & { waiveFee: boolean; approved?: boolean },
) => {
  const next = { ...before, ...changes };
  const property = await loadProperty(tx, before.propertyId);
  const rules = await rulesFor(tx, property);
  const sameType = next.roomTypeId === before.roomTypeId;
  const keptRoom = sameType ? before.roomId : null;

  const place = await placeOf(tx, {
    ...next,
    roomId: changes.roomId === undefined ? keptRoom : changes.roomId,
  });

  const plan = await loadRatePlan(tx, next.ratePlanId);
  const discount = changes.discount ?? before.price.discount;

  if (next.checkOut <= next.checkIn)
    throw fail('CHECK_OUT_BEFORE_CHECK_IN', 'Check-out must be after check-in');

  if (next.checkIn !== before.checkIn) assertDates(next, rules.today);

  if (!sameType && place.booked.status !== 'active')
    throw fail('WRONG_STATUS', `${place.booked.name} is not sold`, { status: place.booked.status });

  if (plan.propertyId !== property.id)
    throw fail('WRONG_PROPERTY', 'That rate plan is in another property', { field: 'ratePlanId' });

  if (plan.id !== before.ratePlanId && plan.status !== 'active') {
    throw fail('WRONG_STATUS', `${plan.name} is not active`, { status: plan.status });
  }

  if (discount !== before.price.discount && !approved) {
    needs(member, PERMISSIONS.priceOverride, 'change the discount');

    if (discount > before.price.discount) await assertWithinLimit(tx, before.propertyId, discount);
  }

  if (keepsItsRoom(before, await databaseNow(tx))) await assertPlaceFree(tx, next, place);
  else if (place.room) {
    await assertRoomFree(tx, { ...next, room: place.room, exceptReservationId: before.id });
  }

  const samePricing =
    sameType &&
    plan.id === before.ratePlanId &&
    next.adults === before.adults &&
    next.children === before.children;

  const price = await quote(tx, {
    ...next,
    plan,
    roomType: place.booked,
    discount,
    taxPercent: samePricing ? before.price.taxPercent : rules.taxPercent,
    taxIncluded: samePricing ? before.price.taxIncluded : rules.taxIncluded,
    keep: samePricing ? before.price : null,
    booker: { orgId: member.orgId, customerId: next.customerId },
  });

  const { discount: _discount, ...fields } = changes;

  const [saved] = await tx
    .update(reservations)
    .set({
      ...fields,
      roomId: place.room?.id ?? null,
      price,
      totalAmount: price.total,
      depositAmount: depositOf(price.total, plan.depositPercent),
      // A new plan brings its own terms; the same plan keeps the ones agreed at booking.
      ...(plan.id === before.ratePlanId
        ? {}
        : {
            cancellationPolicy: plan.cancellationPolicy.length
              ? plan.cancellationPolicy
              : rules.cancellationPolicy,
          }),
    })
    .where(eq(reservations.id, before.id))
    .returning(reservationColumns);

  const after = found(saved, 'reservation');

  return {
    after,
    fee: await chargeShortening(tx, member, { before, after, today: rules.today, waive: waiveFee }),
  };
};

const modify = writes(PERMISSIONS.reservationManage)
  .use(ofRecord('reservation'))
  .route({
    summary:
      'Change a pending or confirmed reservation; new dates, room or plan reprice it, a shorter stay may charge a fee',
  })
  .input(
    ModifyInput.extend(Within.shape).refine(
      ({ waiveFee: _waiveFee, ...input }) => changesSomething('id', 'propertyId')(input),
      NOTHING_TO_CHANGE,
    ),
  )
  .output(Reservation)
  .handler(
    async ({
      input: { id, propertyId: _property, waiveFee, ...changes },
      context: { tx, member },
    }) => {
      const before = await lockReservation(tx, id);

      assertBefore(before, ['pending', 'confirmed']);

      const restayed =
        STAY_FIELDS.some(
          (field) => changes[field] !== undefined && changes[field] !== before[field],
        ) ||
        (changes.discount !== undefined && changes.discount !== before.price.discount);

      if (restayed) {
        const { after, fee } = await restay(tx, member, before, { ...changes, waiveFee });

        await announceUpdated(tx, member, {
          before,
          after,
          what: reservationChange('stay changed', {}),
          fee,
        });

        return after;
      }

      const { discount: _discount, ...fields } = changes;

      const [saved] = await tx
        .update(reservations)
        .set(fields)
        .where(eq(reservations.id, id))
        .returning(reservationColumns);

      const after = found(saved, 'reservation');

      await announceUpdated(tx, member, {
        before,
        after,
        what: reservationChange('details changed', {}),
      });

      return after;
    },
  );

/**
 * Changes a pending or confirmed reservation's discount another member approved: the price is
 * quoted again as `modify` does, without asking for the price override permission or the limit.
 */
export const approvedDiscount = async (
  tx: Tx,
  member: PluginMember,
  { id, discount, stay }: { id: string; discount: number; stay?: z.infer<typeof ApprovedStay> },
) => {
  const before = await lockReservation(tx, id);

  assertBefore(before, ['pending', 'confirmed']);

  const { after, fee } = await restay(tx, member, before, {
    discount,
    waiveFee: false,
    ...stay,
    approved: true,
  });

  await announceUpdated(tx, member, {
    before,
    after,
    what: reservationChange('discount changed', {}),
    fee,
  });

  return after;
};

const assignRoom = writes(PERMISSIONS.reservationManage)
  .use(ofRecord('reservation'))
  .route({
    summary: 'Assign a room to a pending or confirmed reservation, or unassign it with roomId null',
  })
  .input(Within.extend({ id: Id, roomId: Id.nullable() }))
  .output(Reservation)
  .handler(async ({ input, context: { tx, member } }) => {
    const before = await lockReservation(tx, input.id);

    assertBefore(before, ['pending', 'confirmed']);

    const place = await placeOf(tx, { ...before, roomId: input.roomId });

    if (place.room && keepsItsRoom(before, await databaseNow(tx)))
      await assertPlaceFree(tx, before, place);
    else if (place.room) await assertRoomFree(tx, { ...before, room: place.room });

    const [saved] = await tx
      .update(reservations)
      .set({ roomId: input.roomId })
      .where(eq(reservations.id, before.id))
      .returning(reservationColumns);

    const after = found(saved, 'reservation');

    await announceUpdated(tx, member, {
      before,
      after,
      what: place.room
        ? reservationChange('room {{room}} assigned', { room: place.room.number })
        : reservationChange('room unassigned', {}),
    });

    return after;
  });

export const modifyProcedures = { modify, assignRoom };
