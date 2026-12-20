import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { inOrder } from '#/lib/sequence.ts';
import { found } from '#/lib/errors.ts';
import { Money } from '#/lib/validation.ts';
import { Folio } from '#/modules/folios/models/model.ts';
import { stayBalancesOf, Totals } from '#/modules/folios/services/balances.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { reads, writes } from '#/orpc.ts';
import { ofRecord } from '#/modules/access/scope.ts';
import {
  databaseNow,
  keepsItsRoom,
  ReservationListed,
  type ReservationRow,
} from '../models/model.ts';
import {
  depositFrom,
  GroupDeposit,
  groupDepositOf,
  groupMasterOf,
  groupRoomsOf,
  setDeposit,
} from '../services/groupDeposits.ts';
import { assertGroupFits } from '../services/groupFit.ts';
import { GroupRef, holdDeadline, lockGroup, lockGroupInventory } from '../services/groups.ts';
import { holdReservation, placeOf } from '../services/place.ts';
import { createGroup } from './groupCreate.ts';
import { setRoomingList } from './rooming.ts';
import { confirmHeld } from './lifecycle.ts';

const Rooming = ReservationListed.pick({
  id: true,
  number: true,
  roomId: true,
  roomNumber: true,
  roomTypeId: true,
  roomTypeName: true,
  guestId: true,
  guestName: true,
  status: true,
  checkIn: true,
  checkOut: true,
  adults: true,
  children: true,
  heldUntil: true,
  holdExpired: true,
}).extend({
  /** What the room's folios owe together; null for members who cannot view folios. */
  balance: Totals.shape.balance.nullable(),
});

const Master = Folio.pick({ id: true, number: true, currency: true, status: true }).extend({
  totals: Totals,
});

const getGroup = reads(PERMISSIONS.reservationView)
  .use(ofRecord('group', 'groupId'))
  .route({
    summary:
      'Get the group rooming list and deposit figures and, for members who can view folios, its master bill',
  })
  .input(GroupRef)
  .output(
    z.object({
      rooms: z.array(Rooming),
      masterFolio: Master.nullable(),
      deposit: GroupDeposit,
    }),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    const rooms = await groupRoomsOf(tx, input);

    found(rooms[0], 'reservation');

    const master = await groupMasterOf(tx, input);
    const shown = member.can(PERMISSIONS.folioView);

    const balances = shown
      ? await stayBalancesOf(
          tx,
          rooms.map(({ id }) => id),
        )
      : new Map<string, number>();

    return {
      rooms: rooms.map((room) => ({ ...room, balance: balances.get(room.id) ?? null })),
      masterFolio: shown ? master : null,
      deposit: await depositFrom(tx, input, rooms, master),
    };
  });

const setGroupDeposit = writes(PERMISSIONS.reservationManage)
  .use(ofRecord('group', 'groupId'))
  .route({
    summary:
      'Set or clear the deposit a group pays to its master folio, opening that folio; amount in minor units',
  })
  .input(GroupRef.extend({ required: Money.min(1).nullable() }))
  .output(GroupDeposit)
  .handler(async ({ input: { required, ...group }, context: { tx, member } }) => {
    await setDeposit(tx, member, group, required);

    return groupDepositOf(tx, group);
  });

/** Lock the group's pending rooms and their room types. */
const lockPending = async (tx: Tx, group: z.infer<typeof GroupRef>) => {
  const pending = (await lockGroup(tx, group)).filter((room) => room.status === 'pending');

  await lockGroupInventory(tx, group.propertyId, pending);

  return pending;
};

/** Refuse the group unless every pending room that keeps no room now can get one. */
const assertPendingFit = async (
  tx: Tx,
  group: z.infer<typeof GroupRef>,
  pending: ReservationRow[],
) => {
  const now = await databaseNow(tx);

  return assertGroupFits(tx, {
    propertyId: group.propertyId,
    rooms: pending.filter((room) => !keepsItsRoom(room, now)),
  });
};

const confirmGroup = writes(PERMISSIONS.reservationConfirm)
  .use(ofRecord('group', 'groupId'))
  .route({ summary: 'Confirm every pending room in a group, or leave the whole group unchanged' })
  .input(GroupRef)
  .output(z.object({ count: z.int() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const pending = await lockPending(tx, input);
    await assertPendingFit(tx, input, pending);
    await inOrder(pending, (room) => confirmHeld(tx, member, room));

    return { count: pending.length };
  });

const holdGroup = writes(PERMISSIONS.reservationManage)
  .use(ofRecord('group', 'groupId'))
  .route({
    summary:
      'Hold every pending room in a group until a deadline no later than check-out day, or leave the whole group unchanged',
  })
  .input(GroupRef.extend({ heldUntil: z.iso.datetime() }))
  .output(z.object({ count: z.int(), heldUntil: z.iso.datetime() }))
  .handler(async ({ input: { heldUntil, ...group }, context: { tx, member } }) => {
    const rooms = await lockGroup(tx, group);
    const pending = rooms.filter((room) => room.status === 'pending');
    const property = await loadProperty(tx, group.propertyId);
    // The hold cannot outlast the first pending room to leave, or any room when none is pending.
    const leaving = (pending.length ? pending : rooms).map((room) => room.checkOut).toSorted();
    const deadline = holdDeadline(heldUntil, found(leaving[0], 'reservation'), property.timezone);

    await lockGroupInventory(tx, group.propertyId, pending);
    await assertPendingFit(tx, group, pending);
    await inOrder(pending, async (reservation) =>
      holdReservation(tx, member, {
        reservation,
        place: await placeOf(tx, reservation),
        heldUntil: deadline,
      }),
    );

    return { count: pending.length, heldUntil };
  });

export const groupProcedures = {
  createGroup,
  getGroup,
  confirmGroup,
  holdGroup,
  setRoomingList,
  setGroupDeposit,
};
