import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { reservations, stays } from '#/db/schema/reservations.ts';
import { inOrder } from '#/lib/sequence.ts';
import { assertBefore } from '#/modules/reservations/models/model.ts';
import {
  GroupRef,
  inGroup,
  lockGroup,
  lockGroupInventory,
} from '#/modules/reservations/services/groups.ts';
import { writes } from '#/orpc.ts';
import { ofRecord } from '#/modules/access/scope.ts';
import { checkInReservation } from '../services/checkIn.ts';
import { lockDepartureFolios } from '../services/departureFolios.ts';
import { Departing, prepareDeparture, finishDeparture } from '../services/checkOut.ts';

const Count = z.object({ count: z.int() });

const checkInGroup = writes(PERMISSIONS.stayManage)
  .use(ofRecord('group', 'groupId'))
  .route({
    summary:
      'Check all confirmed group rooms in together using their assigned rooms and primary guests',
  })
  .input(GroupRef.extend({ idVerified: z.boolean().default(false) }))
  .output(Count)
  .handler(async ({ input, context: { tx, member } }) => {
    const rooms = await lockGroup(tx, input);

    const arriving = rooms.filter(
      (room) => room.status === 'pending' || room.status === 'confirmed',
    );

    await lockGroupInventory(tx, input.propertyId, arriving);
    await inOrder(arriving, (room) => {
      assertBefore(room, ['confirmed']);

      return checkInReservation(tx, member, {
        reservationId: room.id,
        idVerified: input.idVerified,
      });
    });

    return { count: arriving.length };
  });

const checkOutGroup = writes(PERMISSIONS.stayManage)
  .use(ofRecord('group', 'groupId'))
  .route({
    summary:
      'Check out every in-house room in a group together, settling personal bills and the master folio',
  })
  .input(GroupRef.extend(Departing.shape))
  .output(Count)
  .handler(async ({ input, context: { tx, member } }) => {
    // As in a single checkout or room move, lock stays before their reservations.
    const departing = await tx
      .select({ id: stays.id })
      .from(stays)
      .innerJoin(reservations, eq(reservations.id, stays.reservationId))
      .where(and(inGroup(input), eq(stays.status, 'in_house')))
      .orderBy(asc(stays.id))
      .for('update', { of: stays });

    const rooms = await lockGroup(tx, input);
    const inHouse = rooms.filter((room) => room.status === 'checked_in');
    await lockGroupInventory(tx, input.propertyId, inHouse);
    const bills = await lockDepartureFolios(tx, inHouse);
    const prepared: Awaited<ReturnType<typeof prepareDeparture>>[] = [];
    // A transferred night or discount can change another member's bill. Reprice all stays
    // before deciding whether any member of the group still owes money.
    await inOrder(departing, async (stay) => {
      prepared.push(
        await prepareDeparture(
          tx,
          member,
          { id: stay.id, leaveBalance: input.leaveBalance, waiveFee: input.waiveFee },
          bills,
        ),
      );
    });
    await inOrder(prepared, (departure) =>
      finishDeparture(tx, member, departure, input.leaveBalance),
    );

    return { count: departing.length };
  });

export const groupStayProcedures = { checkInGroup, checkOutGroup };
