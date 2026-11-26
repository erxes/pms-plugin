import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { reservations, stayRooms, stays } from '#/db/schema/reservations.ts';
import { fail, found } from '#/lib/errors.ts';
import { timeIn } from '#/lib/dates.ts';
import { needs, writes } from '#/orpc.ts';
import { closeIfSettled, totalOf } from '#/modules/folios/services/balances.ts';
import { voidPendingInvoices } from '#/modules/folios/services/invoices.ts';
import { folioOfReservation } from '#/modules/folios/models/model.ts';
import { createTask } from '#/modules/housekeeping/models/model.ts';
import { loadProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import { lockReservation, type ReservationRow } from '#/modules/reservations/models/model.ts';
import { changeRoomStatus, loadRoom } from '#/modules/rooms/services/status.ts';
import { assertNoOpenOrders } from '#/modules/services/models/model.ts';
import { Id } from '#/lib/validation.ts';
import { leaveEarly } from './leaveEarly.ts';
import { lockStay, Stay, stayColumns } from '../models/model.ts';

export const checkOut = writes(PERMISSIONS.stayManage)
  .route({
    summary:
      'Check out an in-house stay; the room turns dirty, an early leave may charge a fee, an unpaid folio may refuse',
  })
  .input(
    z.object({
      id: Id,
      leaveBalance: z.boolean().default(false),
      waiveFee: z.boolean().default(false),
    }),
  )
  .output(Stay)
  .handler(async ({ input, context: { tx, member } }) => {
    const stay = await lockStay(tx, input.id);

    if (stay.status !== 'in_house')
      throw fail('WRONG_STATUS', 'This guest has already checked out', { status: stay.status });

    const reservation = await lockReservation(tx, stay.reservationId);

    await assertNoOpenOrders(tx, reservation);

    const property = await loadProperty(tx, stay.propertyId);
    const rules = await rulesFor(tx, member, property);
    const folio = await folioOfReservation(tx, reservation.id);

    const early = await leaveEarly(tx, member, {
      reservation,
      folio,
      today: rules.today,
      waiveFee: input.waiveFee,
    });

    const { balance } = await totalOf(tx, folio.id);

    if (balance > 0 && rules.settleAtCheckOut && !input.leaveBalance) {
      throw fail('BALANCE_DUE', `Folio ${folio.number} is not paid in full`, {
        balance,
        folioId: folio.id,
      });
    }

    if (balance > 0 && rules.settleAtCheckOut) {
      needs(member, PERMISSIONS.folioClose, 'check out with a balance');
    }

    const late =
      rules.today > reservation.checkOut ||
      (rules.today === reservation.checkOut && timeIn(property.timezone) > rules.checkOutTime);

    return depart(tx, member, { stayId: stay.id, reservation, balance, late, early });
  });

interface Departure {
  stayId: string;
  reservation: ReservationRow;
  balance: number;
  late: boolean;
  early: { fee: number; waived: number };
}

const depart = async (tx: Tx, member: PluginMember, departure: Departure) => {
  const { reservation } = departure;

  const checkedOutAt = new Date();

  const [saved] = await tx
    .update(stays)
    .set({ status: 'checked_out', checkedOutAt, checkedOutBy: member.userId })
    .where(eq(stays.id, departure.stayId))
    .returning(stayColumns);

  const stay = found(saved, 'stay');
  const room = await loadRoom(tx, stay.roomId);
  const folio = await folioOfReservation(tx, reservation.id);

  await tx
    .update(stayRooms)
    .set({ toAt: new Date() })
    .where(and(eq(stayRooms.stayId, stay.id), isNull(stayRooms.toAt)));
  await tx
    .update(reservations)
    .set({ status: 'checked_out' })
    .where(eq(reservations.id, reservation.id));
  await changeRoomStatus(tx, member, room, {
    status: 'vacant_dirty',
    reason: `Check-out ${reservation.number}`,
  });
  await createTask(tx, member, {
    propertyId: stay.propertyId,
    roomId: room.id,
    roomNumber: room.number,
    type: 'checkout',
    stayId: stay.id,
  });
  await closeIfSettled(tx, folio, member.userId);

  if (departure.balance <= 0) await voidPendingInvoices(tx, member.orgId, folio.id);

  await publishEvent(tx, {
    orgId: member.orgId,
    type: 'pms.stay.checked_out',
    entityType: 'reservation',
    entityId: reservation.id,
    customerId: reservation.customerId,
    payload: {
      stayId: stay.id,
      reservationId: reservation.id,
      number: reservation.number,
      propertyId: stay.propertyId,
      roomId: room.id,
      roomNumber: room.number,
      late: departure.late,
      balance: departure.balance,
      earlyDepartureFee: departure.early.fee,
      feeWaived: departure.early.waived,
      checkedOutAt: checkedOutAt.toISOString(),
    },
    summary: `Checked out of room ${room.number} (${reservation.number})`,
    actorUserId: member.userId,
  });

  return stay;
};
