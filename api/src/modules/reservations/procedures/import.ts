import { randomUUID } from 'node:crypto';
import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { PERMISSIONS } from '#/core.ts';
import { lockKey, type Tx, withOrg } from '#/db/client.ts';
import { folioItems, folioPayments, folios } from '#/db/schema/folios.ts';
import { reservations, stayRooms, stays } from '#/db/schema/reservations.ts';
import { fail, found } from '#/lib/errors.ts';
import { callsCore } from '#/orpc.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { openFolio } from '#/modules/folios/models/model.ts';
import { queueFolio } from '#/modules/accounting/queue.ts';
import { saveLinks } from '#/modules/guests/link.ts';
import { addTypedNote } from '#/modules/notes/services/notes.ts';
import { openProperty } from '#/modules/properties/procedures/properties.ts';
import { loadRatePlan } from '#/modules/rates/services/quote.ts';
import { changeRoomStatus } from '#/modules/rooms/services/status.ts';
import { nextReservationNumber } from '../services/number.ts';
import { Reservation, reservationColumns } from '../models/model.ts';
import {
  assertConsistent,
  existing,
  FINISHED,
  heldUntilOf,
  HOLDS_ROOM,
  Imported,
  keyOf,
  snapshotOf,
  sourcesOf,
  STAYED,
} from '../services/imported.ts';
import { assertPlaceFree, placeOf } from '../services/place.ts';
import { linkGuests, type Party, resolveParty } from '../services/party.ts';
import { assertPlanRoom } from '#/modules/access/services/limits.ts';
import { roomCause } from '#/manifest/summaries.ts';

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
        cause: roomCause('is occupied: Stay {{number}} imported', { number: reservation.number }),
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
    const sources = sourcesOf(reservation.id, input.charges);

    await tx.insert(folioItems).values(
      input.charges.map((charge, index) => ({
        ...charge,
        ...sources[index],
        orgId: member.orgId,
        folioId: folio.id,
        createdBy: member.userId,
      })),
    );
  }

  if (input.payments.length) {
    await tx.insert(folioPayments).values(
      input.payments.map(({ externalId, paidAt, ...payment }) => {
        const id = randomUUID();

        return {
          ...payment,
          id,
          receiptGroupId: id,
          orgId: member.orgId,
          folioId: folio.id,
          paidAmount: payment.amount,
          refundedAmount: payment.status === 'refunded' ? payment.amount : 0,
          refundedAt: payment.status === 'refunded' ? paidAt : null,
          idempotencyKey: keyOf(externalId),
          createdAt: paidAt,
          createdBy: member.userId,
        };
      }),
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

  await queueFolio(tx, member.orgId, folio);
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
  await lockKey(tx, member.orgId, keyOf(input.externalReference));

  const same = await existing(tx, input);

  if (same) return same;

  assertConsistent(input);
  await assertPlanRoom(tx, member, 'reservation');

  const property = await openProperty(tx, input.propertyId);
  const place = await placeOf(tx, input);
  const plan = await loadRatePlan(tx, input.ratePlanId);

  if (plan.propertyId !== property.id)
    throw fail('WRONG_PROPERTY', 'That rate plan is in another property', { field: 'ratePlanId' });

  const heldUntil = heldUntilOf(input);

  if (HOLDS_ROOM.has(input.status) && (input.status !== 'pending' || heldUntil))
    await assertPlaceFree(tx, input, place);

  if (party.booker) await saveLinks(tx, member.orgId, [party.booker]);

  const [saved] = await tx
    .insert(reservations)
    .values({
      orgId: member.orgId,
      number: await nextReservationNumber(tx, {
        propertyId: input.propertyId,
        at: new Date(input.createdAt),
      }),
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
      heldUntil,
      currency: property.currency,
      price: snapshotOf(input, plan),
      totalAmount: input.totalAmount,
      depositAmount: 0,
      cancellationPolicy: plan.cancellationPolicy,
      specialRequests: input.specialRequests,
      externalReference: input.externalReference,
      idempotencyKey: keyOf(input.externalReference),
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
  await addTypedNote(tx, member, { type: 'reservation', id: reservation.id }, input.notes);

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
  .use(inProperty())
  .route({
    summary:
      'Import one reservation from an old system with any status and dates, its stay, folio charges and payments; idempotent by externalReference',
  })
  .input(Imported)
  .output(Reservation)
  .handler(async ({ input, context: { member } }) => {
    // A rerun returns before it resolves guests, so core gets no second copy of them.
    const same = await withOrg(member.orgId, (tx) => existing(tx, input));

    if (same) return same;

    const party = await resolveParty(member, {
      customerId: input.customerId,
      guests: input.guests,
    });

    return withOrg(member.orgId, (tx) => importReservation(tx, member, input, party));
  });

export const importProcedures = { import: importOne };
