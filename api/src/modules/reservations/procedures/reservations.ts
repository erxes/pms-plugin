import { and, asc, desc, eq, gt, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { Narrow, narrowed, unlessArchived } from '#/modules/listFilter.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { customers } from '#/db/schema/customers.ts';
import { RESERVATION_STATUSES, reservationGuests, reservations } from '#/db/schema/reservations.ts';
import { websiteBookings } from '#/db/schema/website.ts';
import { callsCore, reads, writes } from '#/orpc.ts';
import { inProperty, ofRecord, Within } from '#/modules/access/scope.ts';
import { Folio } from '#/modules/folios/models/model.ts';
import { Totals, withTotals } from '#/modules/folios/services/balances.ts';
import { stayFolios } from '#/modules/folios/services/routing.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import {
  Guest,
  guestColumns,
  GuestRef,
  resolveGuests,
  saveLinks,
  shownTo,
} from '#/modules/guests/link.ts';
import { Day, Id } from '#/lib/validation.ts';
import { firstPageTotal, Page, pageOf, pageOutput } from '#/lib/pagination.ts';
import { Stay, stayOfReservation } from '#/modules/stays/models/model.ts';
import { linkGuests } from '../services/party.ts';
import {
  booker,
  databaseNow,
  listedReservation,
  lockReservation,
  Reservation,
  reservationColumns,
  ReservationListed,
  selectListed,
} from '../models/model.ts';
import { payloadOf } from '../services/place.ts';
import { found } from '#/lib/errors.ts';
import { Tag, tagsByReservation } from '../models/tags.ts';
import { reservationTagProcedures } from './tags.ts';
import { RESERVATION_FILTER } from '../queries/filter.ts';

const guestsOf = (tx: Tx, reservationId: string) =>
  tx
    .select({ ...guestColumns, isPrimary: reservationGuests.isPrimary })
    .from(reservationGuests)
    .innerJoin(customers, eq(customers.customerId, reservationGuests.customerId))
    .where(eq(reservationGuests.reservationId, reservationId))
    .orderBy(desc(reservationGuests.isPrimary), asc(reservationGuests.createdAt));

const ReservationTagged = ReservationListed.extend({ tags: z.array(Tag) });

const Detail = ReservationTagged.extend({
  propertyTimezone: z.string(),
  guests: z.array(Guest.extend({ isPrimary: z.boolean() })),
  folio: Folio.extend({ totals: Totals }),
  folios: z.array(Folio.extend({ totals: Totals })),
  stay: Stay.nullable(),
  /** Booked on the website to pay by bank transfer, and still pending: staff wait for the money. */
  awaitingTransfer: z.boolean(),
  /** Milliseconds until its hold stops keeping the room, by the database's clock, or null. */
  nextChangeIn: z.int().nullable(),
});

const paysByTransfer = async (tx: Tx, reservationId: string) => {
  const [booking] = await tx
    .select({ payBy: websiteBookings.payBy })
    .from(websiteBookings)
    .where(eq(websiteBookings.reservationId, reservationId));

  return booking?.payBy === 'bank_transfer';
};

const list = reads(PERMISSIONS.reservationView)
  .use(inProperty())
  .route({
    summary:
      'List the reservations of a property newest first, filtered by status, YYYY-MM-DD dates, guest or group; archived ones only by the archived filter; paginated',
  })
  .input(
    Page.extend(Narrow.shape).extend({
      propertyId: Id,
      statuses: z.array(z.enum(RESERVATION_STATUSES)).max(6).optional(),
      from: Day.optional(),
      to: Day.optional(),
      arrivingOn: Day.optional(),
      departingOn: Day.optional(),
      customerId: Id.optional(),
      groupId: Id.optional(),
      unassigned: z.boolean().optional(),
    }),
  )
  .output(pageOutput(ReservationTagged))
  .handler(async ({ input, context: { tx, member } }) => {
    const query = selectListed(tx).where(
      and(
        eq(reservations.propertyId, input.propertyId),
        input.statuses?.length ? inArray(reservations.status, input.statuses) : undefined,
        unlessArchived(input, reservations.archivedAt),
        narrowed(input, {
          fields: RESERVATION_FILTER,
          search: [
            reservations.number,
            reservations.externalReference,
            booker.name,
            booker.email,
            booker.phone,
            customers.name,
            customers.email,
            customers.phone,
          ],
          userId: member.userId,
        }),
        input.from ? gt(reservations.checkOut, input.from) : undefined,
        input.to ? lt(reservations.checkIn, input.to) : undefined,
        input.arrivingOn ? eq(reservations.checkIn, input.arrivingOn) : undefined,
        input.departingOn ? eq(reservations.checkOut, input.departingOn) : undefined,
        input.groupId ? eq(reservations.groupId, input.groupId) : undefined,
        input.unassigned ? isNull(reservations.roomId) : undefined,
        input.customerId
          ? or(
              eq(reservations.customerId, input.customerId),
              sql`exists (select 1 from pms_reservation_guests rg where rg.reservation_id = ${reservations.id} and rg.customer_id = ${input.customerId})`,
            )
          : undefined,
        input.cursor
          ? sql`(${reservations.createdAt}, ${reservations.id}) < (select r.created_at, r.id from pms_reservations r where r.id = ${input.cursor})`
          : undefined,
      ),
    );

    const total = await firstPageTotal(tx, input.cursor, query);

    const rows = await query
      .orderBy(desc(reservations.createdAt), desc(reservations.id))
      .limit(input.limit + 1);

    const page = pageOf(rows, input.limit);

    const tags = await tagsByReservation(
      tx,
      page.items.map((item) => item.id),
    );

    return {
      ...page,
      ...total,
      items: page.items.map((item) => ({
        ...item,
        tags: tags.get(item.id)?.map((row) => row.tag) ?? [],
      })),
    };
  });

const detailOf = async (tx: Tx, id: string) => {
  const reservation = await listedReservation(tx, id);

  const bills = await withTotals(tx, await stayFolios(tx, id));

  const folio = found(
    bills.find((bill) => bill.name === null),
    'folio',
  );

  return {
    reservation,
    people: await guestsOf(tx, id),
    folio,
    folios: bills,
    stay: await stayOfReservation(tx, id),
  };
};

const get = reads(PERMISSIONS.reservationView)
  .use(ofRecord('reservation'))
  .route({
    summary:
      'Get one reservation with its guests, folio totals in minor units, stay and the property IANA time zone',
  })
  .input(Within.extend({ id: Id }))
  .output(Detail)
  .handler(async ({ input, context: { tx, member } }) => {
    const { reservation, people, folio, folios: bills, stay } = await detailOf(tx, input.id);
    const { timezone } = await loadProperty(tx, reservation.propertyId);
    const shown = shownTo(member);

    return {
      ...reservation,
      tags: (await tagsByReservation(tx, [input.id])).get(input.id)?.map((row) => row.tag) ?? [],
      propertyTimezone: timezone,
      guests: people.map(({ isPrimary, ...guest }) => ({ ...shown(guest), isPrimary })),
      folio,
      folios: bills,
      stay,
      awaitingTransfer:
        reservation.status === 'pending' && (await paysByTransfer(tx, reservation.id)),
      nextChangeIn:
        reservation.status === 'pending' && reservation.heldUntil && !reservation.holdExpired
          ? reservation.heldUntil.getTime() - (await databaseNow(tx)).getTime()
          : null,
    };
  });

const GuestList = z.object({ items: z.array(Guest.extend({ isPrimary: z.boolean() })) });

const addGuest = callsCore(PERMISSIONS.reservationManage)
  .use(ofRecord('reservation', 'reservationId'))
  .route({
    summary: 'Add a guest to a reservation, creating them in core if new; returns all its guests',
  })
  .input(Within.extend({ reservationId: Id, guest: GuestRef }))
  .output(GuestList)
  .handler(async ({ input, context: { member } }) => {
    const guests = await resolveGuests(member, [input.guest]);

    return withOrg(member.orgId, async (tx) => {
      const reservation = await lockReservation(tx, input.reservationId);
      const current = await guestsOf(tx, reservation.id);

      await linkGuests(tx, member, {
        reservationId: reservation.id,
        guests,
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
  });

const removeGuest = writes(PERMISSIONS.reservationManage)
  .use(ofRecord('reservation', 'reservationId'))
  .route({ summary: 'Remove a guest from a reservation' })
  .input(Within.extend({ reservationId: Id, customerId: Id }))
  .output(z.object({ customerId: z.string() }))
  .handler(async ({ input, context: { tx } }) => {
    await lockReservation(tx, input.reservationId);
    await tx
      .delete(reservationGuests)
      .where(
        and(
          eq(reservationGuests.reservationId, input.reservationId),
          eq(reservationGuests.customerId, input.customerId),
        ),
      );

    return { customerId: input.customerId };
  });

const setPrimaryGuest = writes(PERMISSIONS.reservationManage)
  .use(ofRecord('reservation', 'reservationId'))
  .route({ summary: 'Make a guest of a reservation its primary guest, the one who checks in' })
  .input(Within.extend({ reservationId: Id, customerId: Id }))
  .output(z.object({ customerId: z.string() }))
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
          eq(reservationGuests.customerId, input.customerId),
        ),
      )
      .returning({ id: reservationGuests.id });

    found(linked, 'guest');

    return { customerId: input.customerId };
  });

const setCustomer = callsCore(PERMISSIONS.reservationManage)
  .use(ofRecord('reservation'))
  .route({ summary: 'Set the core customer who booked a reservation, or clear it with null' })
  .input(Within.extend({ id: Id, customerId: Id.nullable() }))
  .output(Reservation)
  .handler(async ({ input, context: { member } }) => {
    const [booking] = input.customerId
      ? await resolveGuests(member, [{ customerId: input.customerId }])
      : [];

    return withOrg(member.orgId, async (tx) => {
      const before = await lockReservation(tx, input.id);

      if (booking) await saveLinks(tx, member.orgId, [booking]);

      const [saved] = await tx
        .update(reservations)
        .set({ customerId: booking?.customerId ?? null })
        .where(eq(reservations.id, before.id))
        .returning(reservationColumns);

      const after = found(saved, 'reservation');

      if (after.customerId !== before.customerId) {
        await publishEvent(tx, {
          orgId: member.orgId,
          propertyId: after.propertyId,
          type: 'pms.reservation.updated',
          entityType: 'reservation',
          entityId: after.id,
          customerId: after.customerId,
          payload: {
            ...payloadOf(after),
            previousTotal: before.totalAmount,
            change: 'customer changed',
            fee: 0,
          },
          summary: `Reservation ${after.number}: customer changed`,
          actorUserId: member.userId,
        });
      }

      return after;
    });
  });

export const reservationProcedures = {
  ...reservationTagProcedures,
  list,
  get,
  addGuest,
  removeGuest,
  setPrimaryGuest,
  setCustomer,
};
