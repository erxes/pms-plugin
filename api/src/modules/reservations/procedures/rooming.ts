import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { PluginMember } from '@erxes/plugin-sdk';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { reservationGuests, reservations } from '#/db/schema/reservations.ts';
import { found } from '#/lib/errors.ts';
import { inOrder } from '#/lib/sequence.ts';
import { changesSomething, Id, NOTHING_TO_CHANGE } from '#/lib/validation.ts';
import { GuestRef, type Linked, resolveGuests } from '#/modules/guests/link.ts';
import { assertRoomFree } from '#/modules/inventory/availability.ts';
import { callsCore } from '#/orpc.ts';
import { ofRecord } from '#/modules/access/scope.ts';
import { assertBefore, databaseNow, keepsItsRoom, type ReservationRow } from '../models/model.ts';
import { GroupRef, inGroup, lockGroup, lockGroupInventory } from '../services/groups.ts';
import { linkGuests } from '../services/party.ts';
import { announceUpdated, assertPlaceFree, placeOf } from '../services/place.ts';
import { reservationChange } from '#/manifest/summaries.ts';

const Entry = z
  .object({
    id: Id,
    roomId: Id.nullable().optional(),
    guest: GuestRef.nullable().optional(),
  })
  .refine(changesSomething('id'), NOTHING_TO_CHANGE);

const RoomingList = GroupRef.extend({
  rooms: z
    .array(Entry)
    .min(1)
    .max(50)
    .refine((entries) => new Set(entries.map((row) => row.id)).size === entries.length),
});

const changePrimary = async (tx: Tx, member: PluginMember, id: string, guest: Linked | null) => {
  await tx
    .delete(reservationGuests)
    .where(and(eq(reservationGuests.reservationId, id), eq(reservationGuests.isPrimary, true)));

  if (!guest) return;
  await linkGuests(tx, member, { reservationId: id, guests: [guest], hasPrimary: false });
  // The selected person may already have been a secondary guest on this reservation.
  await tx
    .update(reservationGuests)
    .set({ isPrimary: true })
    .where(
      and(
        eq(reservationGuests.reservationId, id),
        eq(reservationGuests.customerId, guest.customerId),
      ),
    );
};

type Change = { before: ReservationRow; roomId: string | null; guest: Linked | null | undefined };

const updateRooms = async (tx: Tx, member: PluginMember, propertyId: string, changes: Change[]) => {
  const moved = changes.filter(({ before, roomId }) => roomId !== before.roomId);
  await lockGroupInventory(
    tx,
    propertyId,
    moved.flatMap(({ before, roomId }) => [before, { ...before, roomId }]),
  );

  // Free the old assignments first so two rooms can swap. All final allocations are checked
  // under the same inventory locks, after every move is reflected in the nightly counts.
  await tx
    .update(reservations)
    .set({ roomId: null })
    .where(
      inArray(
        reservations.id,
        moved.map(({ before }) => before.id),
      ),
    );
  await inOrder(moved, async ({ before, roomId }) => {
    const place = await placeOf(tx, { ...before, roomId });

    if (place.room)
      await assertRoomFree(tx, { ...before, room: place.room, exceptReservationId: before.id });
    await tx.update(reservations).set({ roomId }).where(eq(reservations.id, before.id));
  });
  const now = await databaseNow(tx);

  await inOrder(changes, async ({ before, roomId, guest }) => {
    const after = { ...before, roomId };

    if (before.roomId !== roomId && keepsItsRoom(before, now)) {
      await assertPlaceFree(tx, after, await placeOf(tx, after));
    }

    if (guest !== undefined) await changePrimary(tx, member, before.id, guest);
    await announceUpdated(tx, member, {
      before,
      after,
      what: reservationChange('rooming list updated', {}),
    });
  });
};

export const setRoomingList = callsCore(PERMISSIONS.reservationManage)
  .use(ofRecord('group', 'groupId'))
  .route({
    summary:
      'Assign rooms and primary guests to pending or confirmed group reservations in one transaction',
  })
  .input(RoomingList)
  .output(z.object({ count: z.int() }))
  .handler(async ({ input, context: { member } }) => {
    const members = await withOrg(member.orgId, (tx) =>
      tx
        .select({ id: reservations.id, number: reservations.number, status: reservations.status })
        .from(reservations)
        .where(inGroup(input)),
    );

    for (const entry of input.rooms) {
      assertBefore(
        found(
          members.find((room) => room.id === entry.id),
          'reservation',
        ),
        ['pending', 'confirmed'],
      );
    }

    const entries = await Promise.all(
      input.rooms.map(async (entry) => ({
        ...entry,
        guest: entry.guest ? (await resolveGuests(member, [entry.guest]))[0] : entry.guest,
      })),
    );

    return withOrg(member.orgId, async (tx) => {
      const locked = await lockGroup(tx, input);

      const changes = entries.map((entry) => {
        const before = found(
          locked.find((row) => row.id === entry.id),
          'reservation',
        );

        assertBefore(before, ['pending', 'confirmed']);

        return {
          before,
          roomId: entry.roomId === undefined ? before.roomId : entry.roomId,
          guest: entry.guest,
        };
      });

      await updateRooms(tx, member, input.propertyId, changes);

      return { count: changes.length };
    });
  });
