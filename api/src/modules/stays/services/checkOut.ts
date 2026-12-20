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
import { ofRecord, Within } from '#/modules/access/scope.ts';
import { closeIfSettled, totalOf } from '#/modules/folios/services/balances.ts';
import { voidPendingInvoices } from '#/modules/folios/services/invoices.ts';
import { folioOfReservation, type FolioRow, lockFolio } from '#/modules/folios/models/model.ts';
import { groupStillStaying } from '#/modules/folios/services/groups.ts';
import { placeOf } from '#/modules/reservations/services/place.ts';
import { cleanAfterDeparture } from '#/modules/housekeeping/services/afterDeparture.ts';
import { loadProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import { lockReservation, type ReservationRow } from '#/modules/reservations/models/model.ts';
import { changeRoomStatus, loadRoom } from '#/modules/rooms/services/status.ts';
import { assertNoOpenOrders } from '#/modules/services/models/model.ts';
import { Id } from '#/lib/validation.ts';
import { lockDepartureFolios } from './departureFolios.ts';
import { leaveEarly } from './leaveEarly.ts';
import { lockStay, Stay, stayColumns } from '../models/model.ts';
import { roomCause, summary } from '#/manifest/summaries.ts';

export const Departing = z.object({
  leaveBalance: z.boolean().default(false),
  waiveFee: z.boolean().default(false),
});

const CheckOut = Departing.extend(Within.shape).extend({ id: Id });

const departureBalance = async (
  tx: Tx,
  member: PluginMember,
  folio: FolioRow,
  settleAtCheckOut: boolean,
  leaveBalance: boolean,
) => {
  const { balance } = await totalOf(tx, folio.id);

  if (balance > 0 && settleAtCheckOut && !leaveBalance) {
    throw fail('BALANCE_DUE', `Folio ${folio.number} is not paid in full`, {
      balance,
      folioId: folio.id,
    });
  }

  if (balance > 0 && settleAtCheckOut) {
    needs(member, PERMISSIONS.folioClose, 'check out with a balance');
  }

  return balance;
};

export const prepareDeparture = async (
  tx: Tx,
  member: PluginMember,
  input: z.infer<typeof CheckOut>,
  lockedFolios?: FolioRow[],
) => {
  const stay = await lockStay(tx, input.id);

  if (stay.status !== 'in_house')
    throw fail('WRONG_STATUS', 'This guest has already checked out', { status: stay.status });

  const reservation = await lockReservation(tx, stay.reservationId);

  await placeOf(tx, reservation);
  await assertNoOpenOrders(tx, reservation);

  const property = await loadProperty(tx, stay.propertyId);
  const rules = await rulesFor(tx, property);
  const bills = lockedFolios ?? (await lockDepartureFolios(tx, [reservation]));

  const folio = found(
    bills.find((bill) => bill.reservationId === reservation.id && bill.name === null),
    'folio',
  );

  const splits = bills.filter(
    (bill) => bill.reservationId === reservation.id && bill.name !== null,
  );

  const master = reservation.groupId
    ? bills.find(
        (bill) =>
          bill.propertyId === reservation.propertyId && bill.groupId === reservation.groupId,
      )
    : undefined;

  const early = await leaveEarly(tx, member, {
    reservation,
    folio:
      splits.find((bill) => bill.status === 'open' && bill.routes.includes('extra')) ??
      master ??
      folio,
    bills,
    today: rules.today,
    waiveFee: input.waiveFee,
  });

  const late =
    rules.today > reservation.checkOut ||
    (rules.today === reservation.checkOut && timeIn(property.timezone) > rules.checkOutTime);

  return {
    stayId: stay.id,
    reservation,
    early,
    late,
    folio,
    splits,
    master,
    settle: rules.settleAtCheckOut,
  };
};

export const finishDeparture = async (
  tx: Tx,
  member: PluginMember,
  prepared: Awaited<ReturnType<typeof prepareDeparture>>,
  leaveBalance: boolean,
) => {
  const { folio, splits, master, settle, ...details } = prepared;
  const checkBalance = (bill: FolioRow) => departureBalance(tx, member, bill, settle, leaveBalance);
  const balance = await checkBalance(folio);
  const owed = await Promise.all(splits.map(checkBalance));
  const departed = await depart(tx, member, { ...details, balance });

  await settleSplits(tx, member, splits, owed);

  if (master && !(await groupStillStaying(tx, master))) {
    const due = await checkBalance(master);
    await closeIfSettled(tx, await lockFolio(tx, master.id), member.userId);

    if (due <= 0) await voidPendingInvoices(tx, member.orgId, master.id);
  }

  return departed;
};

/** Closes each split folio of the stay that is settled; check-out already refused one that owes. */
const settleSplits = (tx: Tx, member: PluginMember, splits: FolioRow[], owed: number[]) =>
  Promise.all(
    splits.map(async (split, index) => {
      await closeIfSettled(tx, split, member.userId);

      if ((owed[index] ?? 0) <= 0) await voidPendingInvoices(tx, member.orgId, split.id);
    }),
  );

export const checkOut = writes(PERMISSIONS.stayManage)
  .use(ofRecord('stay'))
  .route({ summary: 'Check out an in-house stay, free the room and settle its folios' })
  .input(CheckOut)
  .output(Stay)
  .handler(async ({ input, context: { tx, member } }) => {
    const departure = await prepareDeparture(tx, member, input);

    return finishDeparture(tx, member, departure, input.leaveBalance);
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
    cause: roomCause('is vacant and dirty: Check-out {{number}}', { number: reservation.number }),
  });
  await cleanAfterDeparture(tx, member, { room, stayId: stay.id });
  await closeIfSettled(tx, folio, member.userId);

  if (departure.balance <= 0) await voidPendingInvoices(tx, member.orgId, folio.id);

  await publishEvent(tx, {
    orgId: member.orgId,
    propertyId: stay.propertyId,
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
    summary: summary('Checked out of room {{room}} ({{number}})', {
      room: room.number,
      number: reservation.number,
    }),
    actorUserId: member.userId,
  });

  return stay;
};
