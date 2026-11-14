import { and, asc, desc, eq, gt, ilike, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import {
  guests,
  RESERVATION_STATUSES,
  reservationGuests,
  reservations,
} from '#/db/schema/reservations.ts';
import { reads, writes } from '#/orpc.ts';
import { Folio, folioColumns, Totals, totalOf } from '../folios/model.ts';
import { folios } from '#/db/schema/folios.ts';
import { Guest, guestColumns, GuestInput, shownTo } from '../guests/guests.ts';
import { Day, escapeLike, found, Id, Page, pageOf, Short } from '../shared.ts';
import { Stay, stayOfReservation } from '../stays/model.ts';
import { linkGuests } from './create.ts';
import { listedReservation, lockReservation, ReservationListed, selectListed } from './model.ts';

const guestsOf = (tx: Tx, reservationId: string) =>
  tx
    .select({ ...guestColumns, isPrimary: reservationGuests.isPrimary })
    .from(reservationGuests)
    .innerJoin(guests, eq(guests.id, reservationGuests.guestId))
    .where(eq(reservationGuests.reservationId, reservationId))
    .orderBy(desc(reservationGuests.isPrimary), asc(reservationGuests.createdAt));

const Detail = ReservationListed.extend({
  guests: z.array(Guest.extend({ isPrimary: z.boolean() })),
  folio: Folio.extend({ totals: Totals }),
  stay: Stay.nullable(),
});

const list = reads(PERMISSIONS.reservationView)
  .input(
    Page.extend({
      propertyId: Id.optional(),
      statuses: z.array(z.enum(RESERVATION_STATUSES)).max(6).optional(),
      search: Short.optional(),
      from: Day.optional(),
      to: Day.optional(),
      arrivingOn: Day.optional(),
      departingOn: Day.optional(),
      guestId: Id.optional(),
      customerId: Id.optional(),
      groupId: Id.optional(),
      unassigned: z.boolean().optional(),
    }),
  )
  .output(z.object({ items: z.array(ReservationListed), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx } }) => {
    const text = input.search ? `%${escapeLike(input.search)}%` : null;

    const rows = await selectListed(tx)
      .where(
        and(
          input.propertyId ? eq(reservations.propertyId, input.propertyId) : undefined,
          input.statuses?.length ? inArray(reservations.status, input.statuses) : undefined,
          text
            ? or(
                ilike(reservations.number, text),
                ilike(reservations.contactName, text),
                ilike(reservations.externalReference, text),
                ilike(sql`${guests.firstName} || ' ' || ${guests.lastName}`, text),
              )
            : undefined,
          input.from ? gt(reservations.checkOut, input.from) : undefined,
          input.to ? lt(reservations.checkIn, input.to) : undefined,
          input.arrivingOn ? eq(reservations.checkIn, input.arrivingOn) : undefined,
          input.departingOn ? eq(reservations.checkOut, input.departingOn) : undefined,
          input.customerId ? eq(reservations.customerId, input.customerId) : undefined,
          input.groupId ? eq(reservations.groupId, input.groupId) : undefined,
          input.unassigned ? isNull(reservations.roomId) : undefined,
          input.guestId
            ? sql`exists (select 1 from pms_reservation_guests rg where rg.reservation_id = ${reservations.id} and rg.guest_id = ${input.guestId})`
            : undefined,
          input.cursor
            ? sql`(${reservations.createdAt}, ${reservations.id}) < (select r.created_at, r.id from pms_reservations r where r.id = ${input.cursor})`
            : undefined,
        ),
      )
      .orderBy(desc(reservations.createdAt), desc(reservations.id))
      .limit(input.limit + 1);

    return pageOf(rows, input.limit);
  });

const detailOf = async (tx: Tx, id: string) => {
  const reservation = await listedReservation(tx, id);

  const folio = found(
    (await tx.select(folioColumns).from(folios).where(eq(folios.reservationId, id)))[0],
    'This reservation has no folio',
  );

  return {
    reservation,
    people: await guestsOf(tx, id),
    folio: { ...folio, totals: await totalOf(tx, folio.id) },
    stay: await stayOfReservation(tx, id),
  };
};

const get = reads(PERMISSIONS.reservationView)
  .input(z.object({ id: Id }))
  .output(Detail)
  .handler(async ({ input, context: { tx, member } }) => {
    const { reservation, people, folio, stay } = await detailOf(tx, input.id);
    const shown = shownTo(member);

    return {
      ...reservation,
      guests: people.map(({ isPrimary, ...guest }) => ({ ...shown(guest), isPrimary })),
      folio,
      stay,
    };
  });

const GuestList = z.object({ items: z.array(Guest.extend({ isPrimary: z.boolean() })) });

const addGuest = writes(PERMISSIONS.reservationManage)
  .input(z.object({ reservationId: Id, guest: z.union([z.object({ guestId: Id }), GuestInput]) }))
  .output(GuestList)
  .handler(async ({ input, context: { tx, member } }) => {
    const reservation = await lockReservation(tx, input.reservationId);
    const current = await guestsOf(tx, reservation.id);

    await linkGuests(tx, member, {
      reservationId: reservation.id,
      guests: [input.guest],
      hasPrimary: current.some((guest) => guest.isPrimary),
    });

    const shown = shownTo(member);

    return {
      items: (await guestsOf(tx, reservation.id)).map(({ isPrimary, ...guest }) => ({
        ...shown(guest),
        isPrimary,
      })),
    };
  });

const removeGuest = writes(PERMISSIONS.reservationManage)
  .input(z.object({ reservationId: Id, guestId: Id }))
  .output(z.object({ guestId: z.string() }))
  .handler(async ({ input, context: { tx } }) => {
    await lockReservation(tx, input.reservationId);
    await tx
      .delete(reservationGuests)
      .where(
        and(
          eq(reservationGuests.reservationId, input.reservationId),
          eq(reservationGuests.guestId, input.guestId),
        ),
      );

    return { guestId: input.guestId };
  });

const setPrimaryGuest = writes(PERMISSIONS.reservationManage)
  .input(z.object({ reservationId: Id, guestId: Id }))
  .output(z.object({ guestId: z.string() }))
  .handler(async ({ input, context: { tx } }) => {
    await lockReservation(tx, input.reservationId);
    await tx
      .update(reservationGuests)
      .set({ isPrimary: false })
      .where(eq(reservationGuests.reservationId, input.reservationId));

    const [linked] = await tx
      .update(reservationGuests)
      .set({ isPrimary: true })
      .where(
        and(
          eq(reservationGuests.reservationId, input.reservationId),
          eq(reservationGuests.guestId, input.guestId),
        ),
      )
      .returning({ guestId: reservationGuests.guestId });

    return found(linked, 'That guest is not on this reservation');
  });

export const reservationProcedures = { list, get, addGuest, removeGuest, setPrimaryGuest };
