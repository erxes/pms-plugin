import { createHash, randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { lockKey, type Tx, withOrg } from '#/db/client.ts';
import { folios } from '#/db/schema/folios.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { fail, found } from '#/lib/errors.ts';
import { inOrder } from '#/lib/sequence.ts';
import { Id, Money, Name } from '#/lib/validation.ts';
import { Folio, openFolio } from '#/modules/folios/models/model.ts';
import { Totals, totalOf } from '#/modules/folios/services/balances.ts';
import { GuestRef, resolveGuests } from '#/modules/guests/link.ts';
import { callsCore, needs, reads, writes } from '#/orpc.ts';
import { ReservationListed, type ReservationRow, selectListed } from '../models/model.ts';
import { GroupDeposit, groupDepositOf, setDeposit } from '../services/groupDeposits.ts';
import { GroupRef, inGroup, lockGroup, lockGroupInventory } from '../services/groups.ts';
import { Booking, createReservation } from './create.ts';
import { setRoomingList } from './rooming.ts';
import { confirmHeld } from './lifecycle.ts';

const GroupRoom = Booking.pick({
  roomTypeId: true,
  ratePlanId: true,
  roomId: true,
  adults: true,
  children: true,
}).extend({ guest: GuestRef.optional() });

const GroupBooking = Booking.pick({
  propertyId: true,
  checkIn: true,
  checkOut: true,
  confirm: true,
  companyId: true,
}).extend({
  groupName: Name,
  rooms: z.array(GroupRoom).min(2).max(50),
  customerId: Id.optional(),
  masterFolio: z.boolean().default(false),
  /** The deposit the whole group pays to its master folio, opened for it. */
  depositRequired: Money.optional(),
  idempotencyKey: z.uuid().optional(),
});

const bookedBefore = async (tx: Tx, groupId: string, requestKey: string) => {
  const rooms = await tx
    .select({ id: reservations.id, key: reservations.idempotencyKey })
    .from(reservations)
    .where(eq(reservations.groupId, groupId));

  if (!rooms.length) return null;
  const original = rooms.find((room) => room.key === requestKey);

  if (!original)
    throw fail('TAKEN', 'This key belongs to a different group booking', {
      field: 'idempotencyKey',
    });

  return { groupId, reservationId: original.id };
};

const createGroup = callsCore(PERMISSIONS.reservationManage)
  .route({
    summary:
      'Book every room in a rooming list in one transaction, optionally with a master folio for room charges',
  })
  .input(GroupBooking)
  .output(z.object({ groupId: Id, reservationId: Id }))
  .handler(async ({ input, context: { member } }) => {
    if (input.confirm) needs(member, PERMISSIONS.reservationConfirm, 'confirm a group reservation');

    const groupId = input.idempotencyKey ? `desk-${input.idempotencyKey}` : randomUUID();
    const group = { propertyId: input.propertyId, groupId };

    const requestKey = input.idempotencyKey
      ? `${groupId}:${createHash('sha256').update(JSON.stringify(input)).digest('hex')}`
      : undefined;

    if (requestKey) {
      const same = await withOrg(member.orgId, (tx) => bookedBefore(tx, groupId, requestKey));

      if (same) return same;
    }

    const [booker] = input.customerId
      ? await resolveGuests(member, [{ customerId: input.customerId }])
      : [];

    const rooms = await Promise.all(
      input.rooms.map(async ({ guest, ...room }) => ({
        room,
        guests: guest ? await resolveGuests(member, [guest]) : [],
      })),
    );

    return withOrg(member.orgId, async (tx) => {
      if (requestKey) {
        await lockKey(tx, member.orgId, groupId);
        const same = await bookedBefore(tx, groupId, requestKey);

        if (same) return same;
      }

      const booked: ReservationRow[] = [];

      await lockGroupInventory(tx, input.rooms);
      await inOrder(rooms, async ({ room, guests }, index) => {
        const booking = Booking.parse({
          ...room,
          ...group,
          groupName: input.groupName,
          companyId: input.companyId,
          checkIn: input.checkIn,
          checkOut: input.checkOut,
          confirm: input.confirm,
          idempotencyKey: index === 0 ? requestKey : undefined,
        });

        booked.push(
          await createReservation(tx, member, booking, {
            booker: booker ?? guests[0] ?? null,
            guests,
          }),
        );
      });

      const first = found(booked[0], 'reservation');

      if (input.masterFolio)
        await openFolio(tx, member, { ...group, currency: first.currency }, null, groupId);

      if (input.depositRequired !== undefined)
        await setDeposit(tx, member, group, input.depositRequired);

      return { groupId, reservationId: first.id };
    });
  });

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
});

const Master = Folio.pick({ id: true, number: true, currency: true, status: true }).extend({
  totals: Totals,
});

const getGroup = reads(PERMISSIONS.reservationView)
  .route({
    summary: 'Get the group rooming list and, for members who can view folios, its master bill',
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
    const rooms = await selectListed(tx)
      .where(inGroup(input))
      .orderBy(asc(reservations.number), asc(reservations.id));

    found(rooms[0], 'reservation');

    const [master] = member.can(PERMISSIONS.folioView)
      ? await tx
          .select()
          .from(folios)
          .where(and(eq(folios.propertyId, input.propertyId), eq(folios.groupId, input.groupId)))
      : [];

    return {
      rooms,
      masterFolio: master ? { ...master, totals: await totalOf(tx, master.id) } : null,
      deposit: await groupDepositOf(tx, input),
    };
  });

const setGroupDeposit = writes(PERMISSIONS.reservationManage)
  .route({
    summary:
      'Set or clear the deposit a group pays to its master folio, opening that folio; amount in minor units',
  })
  .input(GroupRef.extend({ required: Money.nullable() }))
  .output(GroupDeposit)
  .handler(async ({ input: { required, ...group }, context: { tx, member } }) => {
    await setDeposit(tx, member, group, required);

    return groupDepositOf(tx, group);
  });

const confirmGroup = writes(PERMISSIONS.reservationConfirm)
  .route({ summary: 'Confirm every pending room in a group, or leave the whole group unchanged' })
  .input(GroupRef)
  .output(z.object({ count: z.int() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const pending = (await lockGroup(tx, input)).filter((room) => room.status === 'pending');
    await lockGroupInventory(tx, pending);
    await inOrder(pending, (room) => confirmHeld(tx, member, room));

    return { count: pending.length };
  });

export const groupProcedures = {
  createGroup,
  getGroup,
  confirmGroup,
  setRoomingList,
  setGroupDeposit,
};
