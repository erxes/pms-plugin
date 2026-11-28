import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { lockKey, type Tx, withOrg } from '#/db/client.ts';
import { folioItems, folioPayments, folios, ITEM_KINDS } from '#/db/schema/folios.ts';
import {
  CHANNELS,
  type PriceSnapshot,
  RESERVATION_STATUSES,
  reservations,
  stayRooms,
  stays,
} from '#/db/schema/reservations.ts';
import { fail, found } from '#/lib/errors.ts';
import { nightsOf } from '#/lib/dates.ts';
import { Day, Id, Money, Short, Text } from '#/lib/validation.ts';
import { callsCore } from '#/orpc.ts';
import { openFolio } from '#/modules/folios/models/model.ts';
import { saveLinks } from '#/modules/guests/link.ts';
import { openProperty } from '#/modules/properties/procedures/properties.ts';
import { loadRatePlan, type RatePlanRow } from '#/modules/rates/services/quote.ts';
import { changeRoomStatus } from '#/modules/rooms/services/status.ts';
import { nextNumber } from '#/modules/settings/procedures/settings.ts';
import { Reservation, reservationColumns } from '../models/model.ts';
import { assertPlaceFree, placeOf } from '../services/place.ts';
import { linkGuests, type Party, People, resolveParty } from '../services/party.ts';

const At = z.coerce.date();

const ImportedCharge = z.object({
  kind: z.enum(ITEM_KINDS).default('room'),
  description: Short.min(1),
  serviceDate: Day,
  quantity: z.int().min(1).max(1000).default(1),
  unitPrice: Money,
  taxAmount: Money.default(0),
  amount: Money,
  productId: Id.nullable().default(null),
});

const ImportedPayment = z.object({
  method: z.enum(['cash', 'card', 'bank_transfer', 'other']).default('other'),
  amount: Money.min(1),
  status: z.enum(['paid', 'refunded']).default('paid'),
  reference: Short.default(''),
  paidAt: At,
  /** The payment's id in the old system, so a second run skips it. */
  externalId: Short.min(1),
});

const Imported = z
  .object({
    /** The record's id in the old system: importing it again returns the first copy. */
    externalReference: Short.min(1),
    propertyId: Id,
    roomTypeId: Id,
    ratePlanId: Id,
    roomId: Id.nullable().default(null),
    checkIn: Day,
    checkOut: Day,
    adults: z.int().min(1).max(50).default(1),
    children: z.int().min(0).max(50).default(0),
    channel: z.enum(CHANNELS).default('direct'),
    status: z.enum(RESERVATION_STATUSES),
    /** What the guest agreed to pay for the room, before any later charges. */
    totalAmount: Money,
    discount: Money.default(0),
    groupName: Short.default(''),
    specialRequests: Text.default(''),
    notes: Text.default(''),
    cancelReason: Short.default(''),
    createdAt: At,
    confirmedAt: At.nullable().default(null),
    cancelledAt: At.nullable().default(null),
    checkedInAt: At.nullable().default(null),
    checkedOutAt: At.nullable().default(null),
    charges: z.array(ImportedCharge).max(400).default([]),
    payments: z.array(ImportedPayment).max(100).default([]),
  })
  .extend(People.shape);

type Imported = z.infer<typeof Imported>;

const STAYED = new Set<string>(['checked_in', 'checked_out']);
const HOLDS_ROOM = new Set<string>(['confirmed', 'checked_in']);
const FINISHED = new Set<string>(['checked_out', 'cancelled', 'no_show']);

/** The old system kept one total, not nightly prices: it is spread over the nights. */
const snapshotOf = (input: Imported, plan: RatePlanRow): PriceSnapshot => {
  const days = nightsOf(input.checkIn, input.checkOut);
  const gross = input.totalAmount + input.discount;
  const each = Math.floor(gross / days.length);

  return {
    ratePlanId: plan.id,
    ratePlanCode: plan.code,
    ratePlanName: plan.name,
    mealPlan: plan.mealPlan,
    nights: days.map((date, index) => ({
      date,
      rateId: '',
      price: index === days.length - 1 ? gross - each * index : each,
      tax: 0,
    })),
    roomTotal: gross,
    discount: input.discount,
    taxPercent: 0,
    taxIncluded: true,
    tax: 0,
    total: input.totalAmount,
    quotedAt: input.createdAt.toISOString(),
  };
};

const assertConsistent = (input: Imported) => {
  if (input.checkOut <= input.checkIn)
    throw fail('CHECK_OUT_BEFORE_CHECK_IN', 'Check-out must be after check-in');

  if (STAYED.has(input.status) && !input.roomId)
    throw fail('ROOM_REQUIRED', 'A stay that happened needs its room');

  if (STAYED.has(input.status) && !input.checkedInAt)
    throw fail('WRONG_STATUS', 'A stay that happened needs its check-in time', {
      status: input.status,
    });

  if (input.status === 'checked_out' && !input.checkedOutAt)
    throw fail('WRONG_STATUS', 'A finished stay needs its check-out time', {
      status: input.status,
    });
};

const existing = async (tx: Tx, externalReference: string) => {
  const [same] = await tx
    .select(reservationColumns)
    .from(reservations)
    .where(eq(reservations.externalReference, externalReference));

  return same;
};

const importStay = async (
  tx: Tx,
  member: PluginMember,
  reservation: { id: string; number: string; propertyId: string },
  input: Imported & { roomId: string; checkedInAt: Date },
) => {
  const inHouse = input.status === 'checked_in';

  const [saved] = await tx
    .insert(stays)
    .values({
      orgId: member.orgId,
      reservationId: reservation.id,
      propertyId: reservation.propertyId,
      roomId: input.roomId,
      status: inHouse ? 'in_house' : 'checked_out',
      checkedInAt: input.checkedInAt,
      checkedOutAt: inHouse ? null : input.checkedOutAt,
      checkedInBy: member.userId,
      checkedOutBy: inHouse ? null : member.userId,
      notes: 'Imported',
    })
    .returning({ id: stays.id });

  const stay = found(saved, 'stay');

  await tx.insert(stayRooms).values({
    orgId: member.orgId,
    stayId: stay.id,
    roomId: input.roomId,
    fromAt: input.checkedInAt,
    toAt: inHouse ? null : input.checkedOutAt,
    reason: 'Imported',
    movedBy: member.userId,
  });

  if (inHouse) {
    await changeRoomStatus(
      tx,
      member,
      { id: input.roomId },
      {
        status: 'occupied',
        reason: `Imported stay ${reservation.number}`,
      },
    );
  }
};

/** The bill as it stood: its charges, its payments, and closed when the stay is over. */
const importFolio = async (
  tx: Tx,
  member: PluginMember,
  reservation: { id: string; propertyId: string; currency: string },
  input: Imported,
) => {
  const folio = await openFolio(tx, member, reservation, reservation.id);

  if (input.charges.length) {
    await tx.insert(folioItems).values(
      input.charges.map((charge) => ({
        ...charge,
        orgId: member.orgId,
        folioId: folio.id,
        sourceType: 'import',
        createdBy: member.userId,
      })),
    );
  }

  if (input.payments.length) {
    await tx.insert(folioPayments).values(
      input.payments.map(({ externalId, paidAt, ...payment }) => ({
        ...payment,
        orgId: member.orgId,
        folioId: folio.id,
        paidAmount: payment.amount,
        refundedAmount: payment.status === 'refunded' ? payment.amount : 0,
        idempotencyKey: `import:${externalId}`,
        createdAt: paidAt,
        createdBy: member.userId,
      })),
    );
  }

  if (FINISHED.has(input.status)) {
    await tx
      .update(folios)
      .set({
        status: 'closed',
        closedAt: input.checkedOutAt ?? input.cancelledAt ?? input.createdAt,
        closedBy: member.userId,
      })
      .where(eq(folios.id, folio.id));
  }
};

/**
 * Write one reservation from an old system as it stood: any status and dates,
 * its stay, charges and payments. Nothing is announced, sent or charged again.
 */
export const importReservation = async (
  tx: Tx,
  member: PluginMember,
  input: Imported,
  party: Party,
) => {
  await lockKey(tx, member.orgId, `import:${input.externalReference}`);

  const same = await existing(tx, input.externalReference);

  if (same) return same;

  assertConsistent(input);

  const property = await openProperty(tx, input.propertyId);
  const place = await placeOf(tx, input);
  const plan = await loadRatePlan(tx, input.ratePlanId);

  if (plan.propertyId !== property.id)
    throw fail('WRONG_PROPERTY', 'That rate plan is in another property', { field: 'ratePlanId' });

  if (HOLDS_ROOM.has(input.status)) await assertPlaceFree(tx, input, place);

  if (party.booker) await saveLinks(tx, member.orgId, [party.booker]);

  const [saved] = await tx
    .insert(reservations)
    .values({
      orgId: member.orgId,
      number: await nextNumber(tx, member.orgId, 'reservation'),
      propertyId: input.propertyId,
      roomTypeId: input.roomTypeId,
      roomId: input.roomId,
      ratePlanId: plan.id,
      groupName: input.groupName,
      channel: input.channel,
      customerId: party.booker?.customerId ?? null,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      adults: input.adults,
      children: input.children,
      status: input.status,
      currency: property.currency,
      price: snapshotOf(input, plan),
      totalAmount: input.totalAmount,
      depositAmount: 0,
      cancellationPolicy: plan.cancellationPolicy,
      specialRequests: input.specialRequests,
      notes: input.notes,
      externalReference: input.externalReference,
      confirmedAt: input.confirmedAt,
      cancelledAt: input.cancelledAt,
      cancelReason: input.cancelReason,
      createdAt: input.createdAt,
      createdBy: member.userId,
    })
    .returning(reservationColumns);

  const reservation = found(saved, 'reservation');

  await linkGuests(tx, member, {
    reservationId: reservation.id,
    guests: party.guests,
    hasPrimary: false,
  });

  if (STAYED.has(input.status) && input.roomId && input.checkedInAt) {
    await importStay(tx, member, reservation, {
      ...input,
      roomId: input.roomId,
      checkedInAt: input.checkedInAt,
    });
  }

  await importFolio(tx, member, reservation, input);

  return reservation;
};

const importOne = callsCore(PERMISSIONS.reservationImport)
  .route({
    summary:
      'Import one reservation from an old system with any status and dates, its stay, folio charges and payments; idempotent by externalReference',
  })
  .input(Imported)
  .output(Reservation)
  .handler(async ({ input, context: { member } }) => {
    const party = await resolveParty(member, {
      customerId: input.customerId,
      guests: input.guests,
    });

    return withOrg(member.orgId, (tx) => importReservation(tx, member, input, party));
  });

export const importProcedures = { import: importOne };
