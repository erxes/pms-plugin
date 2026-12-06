import { createHash, randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { lockKey, type Tx, withOrg } from '#/db/client.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { fail, found } from '#/lib/errors.ts';
import { inOrder } from '#/lib/sequence.ts';
import { Id, Money, Name } from '#/lib/validation.ts';
import { openFolio } from '#/modules/folios/models/model.ts';
import { GuestRef, resolveGuests } from '#/modules/guests/link.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { callsCore, needs } from '#/orpc.ts';
import { inProperty } from '#/modules/access/scope.ts';
import type { ReservationRow } from '../models/model.ts';
import { setDeposit } from '../services/groupDeposits.ts';
import { assertGroupFits } from '../services/groupFit.ts';
import { holdDeadline, lockGroupInventory } from '../services/groups.ts';
import { Booking, createReservation } from './create.ts';

const MAX_GROUP_ROOMS = 50;

const GroupRoom = Booking.pick({
  roomTypeId: true,
  ratePlanId: true,
  roomId: true,
  adults: true,
  children: true,
}).extend({
  /** How many rooms this line books; a line for several rooms names no room and no guest. */
  quantity: z.int().min(1).max(MAX_GROUP_ROOMS).default(1),
  guest: GuestRef.optional(),
});

const GroupBooking = Booking.pick({
  propertyId: true,
  checkIn: true,
  checkOut: true,
  companyId: true,
})
  .extend({
    groupName: Name,
    rooms: z.array(GroupRoom).min(1).max(MAX_GROUP_ROOMS),
    /** The contact who books for the group; the booker of every room, never a room's guest. */
    organizer: GuestRef.optional(),
    /** An inquiry keeps no room, a hold keeps them until `heldUntil`, a confirmation keeps them. */
    stage: z.enum(['inquiry', 'hold', 'confirm']),
    heldUntil: z.iso.datetime().optional(),
    masterFolio: z.boolean().default(false),
    /** The deposit the whole group pays to its master folio, opened for it. */
    depositRequired: Money.min(1).optional(),
    idempotencyKey: z.uuid().optional(),
  })
  .refine((booking) => booking.stage === 'hold' || booking.heldUntil === undefined, {
    message: 'Only a hold takes a deadline',
    path: ['heldUntil'],
  });

type GroupBooking = z.infer<typeof GroupBooking>;

/** One room per unit of each line's quantity. */
const roomsOf = (lines: GroupBooking['rooms']) => {
  const total = lines.reduce((sum, line) => sum + line.quantity, 0);

  if (total < 2 || total > MAX_GROUP_ROOMS)
    throw fail('GROUP_SIZE', `A group books 2 to ${MAX_GROUP_ROOMS} rooms`);

  if (lines.some((line) => line.quantity > 1 && (line.roomId !== null || line.guest)))
    throw fail('QUANTITY_WITH_ROOM', 'A row for several rooms cannot name a room or a guest');

  return lines.flatMap(({ quantity, ...room }) => Array.from({ length: quantity }, () => room));
};

const bookedBefore = async (
  tx: Tx,
  { propertyId, groupId }: { propertyId: string; groupId: string },
  requestKey: string,
) => {
  const rooms = await tx
    .select({ id: reservations.id, key: reservations.idempotencyKey })
    .from(reservations)
    .where(and(eq(reservations.propertyId, propertyId), eq(reservations.groupId, groupId)));

  if (!rooms.length) return null;
  const original = rooms.find((room) => room.key === requestKey);

  if (!original)
    throw fail('TAKEN', 'This key belongs to a different group booking', {
      field: 'idempotencyKey',
    });

  return { groupId, reservationId: original.id };
};

const STAGES = {
  inquiry: { hold: false, confirm: false },
  hold: { hold: true, confirm: false },
  confirm: { hold: true, confirm: true },
} as const;

/** The hold deadline the stage asks for, checked against the property's check-out day. */
const deadlineOf = async (tx: Tx, input: GroupBooking) => {
  if (input.stage !== 'hold') return undefined;

  const property = await loadProperty(tx, input.propertyId);

  return holdDeadline(input.heldUntil, input.checkOut, property.timezone);
};

export const createGroup = callsCore(PERMISSIONS.reservationManage)
  .use(inProperty())
  .route({
    summary:
      'Book a group by room-type lines with a quantity, as an inquiry, a hold until a deadline or a confirmed booking; all rooms or none',
  })
  .input(GroupBooking)
  .output(z.object({ groupId: Id, reservationId: Id }))
  .handler(async ({ input, context: { member } }) => {
    if (input.stage === 'confirm')
      needs(member, PERMISSIONS.reservationConfirm, 'confirm a group reservation');

    const lines = roomsOf(input.rooms);

    // Keys are per property, so the group a key names is too.
    const groupId = input.idempotencyKey
      ? `desk-${input.propertyId}-${input.idempotencyKey}`
      : randomUUID();

    const group = { propertyId: input.propertyId, groupId };

    const requestKey = input.idempotencyKey
      ? `${groupId}:${createHash('sha256').update(JSON.stringify(input)).digest('hex')}`
      : undefined;

    if (requestKey) {
      const same = await withOrg(member.orgId, (tx) => bookedBefore(tx, group, requestKey));

      if (same) return same;
    }

    const [booker] = input.organizer ? await resolveGuests(member, [input.organizer]) : [];

    const rooms = await Promise.all(
      lines.map(async ({ guest, ...room }) => ({
        room,
        guests: guest ? await resolveGuests(member, [guest]) : [],
      })),
    );

    return withOrg(member.orgId, async (tx) => {
      if (requestKey) {
        await lockKey(tx, member.orgId, groupId);
        const same = await bookedBefore(tx, group, requestKey);

        if (same) return same;
      }

      const heldUntil = await deadlineOf(tx, input);
      const booked: ReservationRow[] = [];

      // An inquiry keeps no room, so it neither locks nor checks the room types.
      if (input.stage !== 'inquiry') {
        await lockGroupInventory(tx, input.propertyId, lines);
        await assertGroupFits(tx, {
          propertyId: input.propertyId,
          rooms: lines.map((line) => ({
            ...line,
            checkIn: input.checkIn,
            checkOut: input.checkOut,
          })),
        });
      }

      await inOrder(rooms, async ({ room, guests }, index) => {
        const booking = Booking.parse({
          ...room,
          ...group,
          ...STAGES[input.stage],
          groupName: input.groupName,
          companyId: input.companyId,
          checkIn: input.checkIn,
          checkOut: input.checkOut,
          idempotencyKey: index === 0 ? requestKey : undefined,
        });

        booked.push(
          await createReservation(
            tx,
            member,
            booking,
            { booker: booker ?? guests[0] ?? null, guests },
            { heldUntil },
          ),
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
