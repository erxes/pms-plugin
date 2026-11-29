import { and, asc, desc, eq, gt, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import {
  archivedField,
  type FilterFields,
  Narrow,
  narrowed,
  unlessArchived,
} from '#/modules/listFilter.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { customers } from '#/db/schema/customers.ts';
import { folios } from '#/db/schema/folios.ts';
import { rooms } from '#/db/schema/property.ts';
import { RESERVATION_STATUSES, reservationGuests, reservations } from '#/db/schema/reservations.ts';
import { websiteBookings } from '#/db/schema/website.ts';
import { callsCore, reads, writes } from '#/orpc.ts';
import { Folio, folioColumns } from '#/modules/folios/models/model.ts';
import { Totals, totalOf } from '#/modules/folios/services/balances.ts';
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
  listedReservation,
  lockReservation,
  Reservation,
  reservationColumns,
  ReservationListed,
  selectListed,
} from '../models/model.ts';
import { payloadOf } from '../services/place.ts';
import { found } from '#/lib/errors.ts';

const guestsOf = (tx: Tx, reservationId: string) =>
  tx
    .select({ ...guestColumns, isPrimary: reservationGuests.isPrimary })
    .from(reservationGuests)
    .innerJoin(customers, eq(customers.customerId, reservationGuests.customerId))
    .where(eq(reservationGuests.reservationId, reservationId))
    .orderBy(desc(reservationGuests.isPrimary), asc(reservationGuests.createdAt));

const Detail = ReservationListed.extend({
  propertyTimezone: z.string(),
  guests: z.array(Guest.extend({ isPrimary: z.boolean() })),
  folio: Folio.extend({ totals: Totals }),
  stay: Stay.nullable(),
  /** Booked on the website to pay by bank transfer, and still pending: staff wait for the money. */
  awaitingTransfer: z.boolean(),
});

const paysByTransfer = async (tx: Tx, reservationId: string) => {
  const [booking] = await tx
    .select({ payBy: websiteBookings.payBy })
    .from(websiteBookings)
    .where(eq(websiteBookings.reservationId, reservationId));

  return booking?.payBy === 'bank_transfer';
};

const FILTER: FilterFields = {
  'subject.number': { expr: reservations.number, type: 'text' },
  'subject.guestName': { expr: customers.name, type: 'text' },
  'subject.customerName': { expr: booker.name, type: 'text' },
  'subject.propertyId': { expr: reservations.propertyId, type: 'select' },
  'subject.roomTypeId': { expr: reservations.roomTypeId, type: 'select' },
  'subject.status': { expr: reservations.status, type: 'select' },
  'subject.channel': { expr: reservations.channel, type: 'select' },
  'subject.checkIn': { expr: reservations.checkIn, type: 'date' },
  'subject.checkOut': { expr: reservations.checkOut, type: 'date' },
  'subject.roomNumber': { expr: rooms.number, type: 'text' },
  'subject.groupName': { expr: reservations.groupName, type: 'text' },
  'subject.externalReference': { expr: reservations.externalReference, type: 'text' },
  'subject.createdAt': { expr: reservations.createdAt, type: 'date' },
  ...archivedField(reservations.archivedAt),
};

const list = reads(PERMISSIONS.reservationView)
  .route({
    summary:
      'List reservations newest first, filtered by property, status, YYYY-MM-DD dates, guest or group; archived ones only by the archived filter; paginated',
  })
  .input(
    Page.extend(Narrow.shape).extend({
      propertyId: Id.optional(),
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
  .output(pageOutput(ReservationListed))
  .handler(async ({ input, context: { tx, member } }) => {
    const query = selectListed(tx).where(
      and(
        input.propertyId ? eq(reservations.propertyId, input.propertyId) : undefined,
        input.statuses?.length ? inArray(reservations.status, input.statuses) : undefined,
        unlessArchived(input, reservations.archivedAt),
        narrowed(input, {
          fields: FILTER,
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

    return { ...pageOf(rows, input.limit), ...total };
  });

const detailOf = async (tx: Tx, id: string) => {
  const reservation = await listedReservation(tx, id);

  const folio = found(
    (await tx.select(folioColumns).from(folios).where(eq(folios.reservationId, id)))[0],
    'folio',
  );

  return {
    reservation,
    people: await guestsOf(tx, id),
    folio: { ...folio, totals: await totalOf(tx, folio.id) },
    stay: await stayOfReservation(tx, id),
  };
};

const get = reads(PERMISSIONS.reservationView)
  .route({
    summary:
      'Get one reservation with its guests, folio totals in minor units, stay and the property IANA time zone',
  })
  .input(z.object({ id: Id }))
  .output(Detail)
  .handler(async ({ input, context: { tx, member } }) => {
    const { reservation, people, folio, stay } = await detailOf(tx, input.id);
    const { timezone } = await loadProperty(tx, reservation.propertyId);
    const shown = shownTo(member);

    return {
      ...reservation,
      propertyTimezone: timezone,
      guests: people.map(({ isPrimary, ...guest }) => ({ ...shown(guest), isPrimary })),
      folio,
      stay,
      awaitingTransfer:
        reservation.status === 'pending' && (await paysByTransfer(tx, reservation.id)),
    };
  });

const GuestList = z.object({ items: z.array(Guest.extend({ isPrimary: z.boolean() })) });

const addGuest = callsCore(PERMISSIONS.reservationManage)
  .route({
    summary: 'Add a guest to a reservation, creating them in core if new; returns all its guests',
  })
  .input(z.object({ reservationId: Id, guest: GuestRef }))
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
  .route({ summary: 'Remove a guest from a reservation' })
  .input(z.object({ reservationId: Id, customerId: Id }))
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
  .route({ summary: 'Make a guest of a reservation its primary guest, the one who checks in' })
  .input(z.object({ reservationId: Id, customerId: Id }))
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
  .route({ summary: 'Set the core customer who booked a reservation, or clear it with null' })
  .input(z.object({ id: Id, customerId: Id.nullable() }))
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
  list,
  get,
  addGuest,
  removeGuest,
  setPrimaryGuest,
  setCustomer,
};
