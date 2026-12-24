import type { PluginMember } from '@erxes/plugin-sdk';
import { and, asc, eq, gt, inArray, lt } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { outletHalls, outlets } from '#/db/schema/restaurant.ts';
import { TABLE_BOOKING_STATUSES, tableBookings } from '#/db/schema/tableBookings.ts';
import { reads, writes } from '#/orpc.ts';
import { fail, found } from '#/lib/errors.ts';
import { Id } from '#/lib/validation.ts';
import {
  assertInOutlet,
  inOutlet,
  inProperty,
  ofRecord,
  outletsOf,
  Within,
} from '#/modules/access/scope.ts';
import {
  checkPlace,
  checkStay,
  Guest,
  GuestChanges,
  HOLDING,
  loadBooking,
  Place,
  selectBookings,
  TableBooking,
  TableIds,
} from '../rules/bookings.ts';
import { seatCheck } from '../services/openCheck.ts';
import { freeProcedure } from './bookingFree.ts';

/** At most a week of bookings at once, as a timeline or a list shows them. */
const MAX_RANGE_MS = 7 * 24 * 3_600_000;

/** The bookings that overlap a stretch of time, at an outlet or a property, by their start. */
const list = reads(PERMISSIONS.tableBookingView)
  .use(inProperty())
  .route({ summary: "List an outlet's table bookings between two times" })
  .input(
    z
      .object({
        propertyId: Id,
        outletId: Id.optional(),
        from: z.coerce.date(),
        to: z.coerce.date(),
        statuses: z.array(z.enum(TABLE_BOOKING_STATUSES)).optional(),
      })
      .refine((input) => input.to.getTime() - input.from.getTime() <= MAX_RANGE_MS, {
        message: 'Ask for a week at most',
      }),
  )
  .output(z.array(TableBooking))
  .handler(async ({ input, context: { tx, member } }) => {
    const outletIds = await outletsOf(tx, member);

    return selectBookings(tx)
      .where(
        and(
          eq(tableBookings.propertyId, input.propertyId),
          input.outletId ? eq(tableBookings.outletId, input.outletId) : undefined,
          outletIds ? inArray(tableBookings.outletId, outletIds) : undefined,
          input.statuses ? inArray(tableBookings.status, input.statuses) : undefined,
          lt(tableBookings.startsAt, input.to),
          gt(tableBookings.endsAt, input.from),
        ),
      )
      .orderBy(asc(tableBookings.startsAt), asc(tableBookings.id))
      .limit(1000);
  });

const get = reads(PERMISSIONS.tableBookingView)
  .use(ofRecord('tableBooking'))
  .use(inOutlet('tableBooking'))
  .route({ summary: 'Get one table booking by id' })
  .input(Within.extend({ id: Id }))
  .output(TableBooking)
  .handler(({ input, context: { tx } }) => loadBooking(tx, input.id));

/** Staff book tables, or a whole hall guests book whole, for a party: it is booked at once. */
const create = writes(PERMISSIONS.tableBookingManage)
  .use(ofRecord('hall', 'hallId'))
  .use(inOutlet('hall', 'hallId'))
  .route({ summary: 'Book tables of a hall, or a whole hall, for a party at a time' })
  .input(Place.extend(Guest.shape).extend(Within.shape))
  .output(TableBooking)
  .handler(async ({ input: { propertyId: _property, ...input }, context: { tx, member } }) => {
    const { outlet } = await checkPlace(tx, input);

    const [created] = await tx
      .insert(tableBookings)
      .values({
        ...input,
        orgId: member.orgId,
        propertyId: outlet.propertyId,
        outletId: outlet.id,
        status: 'booked',
        source: 'staff',
        createdBy: member.userId,
      })
      .returning({ id: tableBookings.id });

    return loadBooking(tx, found(created, 'table_booking').id);
  });

/** A booking that still holds its tables, or WRONG_STATUS. */
const holding = async (tx: Tx, id: string) => {
  const booking = await loadBooking(tx, id);

  if (!HOLDING.some((status) => status === booking.status)) {
    throw fail('WRONG_STATUS', `The booking is ${booking.status}`, { status: booking.status });
  }

  return booking;
};

/** Whether a booking's place or time differs from the one it holds. */
const movesFrom = (current: Place, place: Place) =>
  place.hallId !== current.hallId ||
  place.wholeHall !== current.wholeHall ||
  place.startsAt.getTime() !== current.startsAt.getTime() ||
  place.endsAt.getTime() !== current.endsAt.getTime() ||
  place.tableIds.length !== current.tableIds.length ||
  place.tableIds.some((tableId) => !current.tableIds.includes(tableId));

/**
 * A place and time checked as a new booking's are, with the outlet it is at. A booking stays in
 * its property: a hall of another one is `WRONG_PROPERTY`. The member must work at that outlet.
 */
const movedTo = async (
  tx: Tx,
  member: PluginMember,
  place: Parameters<typeof checkPlace>[1],
  current: { id: string; propertyId: string },
) => {
  const [hall] = await tx
    .select({ propertyId: outlets.propertyId, outletId: outlets.id })
    .from(outletHalls)
    .innerJoin(outlets, eq(outlets.id, outletHalls.outletId))
    .where(eq(outletHalls.id, place.hallId));

  const { propertyId, outletId } = found(hall, 'outlet_hall');

  if (propertyId !== current.propertyId) {
    throw fail('WRONG_PROPERTY', 'That hall is in another property', { field: 'hallId' });
  }

  // Before the tables are checked, so a refusal never says when another outlet's are taken.
  await assertInOutlet(tx, member, outletId);
  await checkPlace(tx, place, current.id);

  return { ...place, propertyId, outletId };
};

/** Moves a booking to other tables or another time, or changes its guest's details. */
const update = writes(PERMISSIONS.tableBookingManage)
  .use(ofRecord('tableBooking'))
  .use(inOutlet('tableBooking'))
  .route({ summary: 'Move a table booking or change its party, guest or tables' })
  .input(
    Within.extend({
      id: Id,
      hallId: Id.optional(),
      tableIds: TableIds.optional(),
      wholeHall: z.boolean().optional(),
      startsAt: z.coerce.date().optional(),
      endsAt: z.coerce.date().optional(),
      ...GuestChanges.shape,
    }),
  )
  .output(TableBooking)
  .handler(
    async ({ input: { id, propertyId: _property, ...changes }, context: { tx, member } }) => {
      const current = await holding(tx, id);

      const place = {
        hallId: changes.hallId ?? current.hallId,
        tableIds: changes.tableIds ?? (changes.wholeHall ? [] : current.tableIds),
        wholeHall: changes.wholeHall ?? (changes.tableIds?.length ? false : current.wholeHall),
        startsAt: changes.startsAt ?? current.startsAt,
        endsAt: changes.endsAt ?? current.endsAt,
      };

      // The place and time are checked again only once they change: the guest's name or note
      // still change after the outlet's hours do.
      const moved = movesFrom(current, place)
        ? await movedTo(
            tx,
            member,
            { ...place, reservationId: changes.reservationId ?? current.reservationId },
            current,
          )
        : await checkStay(tx, current.propertyId, changes.reservationId).then(() => ({}));

      await tx
        .update(tableBookings)
        .set({ ...changes, ...moved })
        .where(eq(tableBookings.id, id));

      return loadBooking(tx, id);
    },
  );

/** Which status each step leads from. */
const STEPS = {
  booked: ['requested'],
  seated: ['booked', 'requested'],
  completed: ['seated'],
  cancelled: ['requested', 'booked'],
  no_show: ['booked', 'requested'],
} as const satisfies Partial<Record<(typeof TABLE_BOOKING_STATUSES)[number], readonly string[]>>;

const stampOf = (status: keyof typeof STEPS, now: Date) =>
  ({
    booked: {},
    seated: { seatedAt: now },
    completed: { completedAt: now },
    cancelled: { cancelledAt: now },
    no_show: {},
  })[status];

/**
 * Moves a booking on, one step at a time: `booked` confirms a request, `seated` opens the party's
 * check at its first table, `completed` when they leave, `cancelled` or `no_show`.
 */
const setStatus = writes(PERMISSIONS.tableBookingManage)
  .use(ofRecord('tableBooking'))
  .use(inOutlet('tableBooking'))
  .route({ summary: 'Seat, cancel or mark a table booking a no-show' })
  .input(
    Within.extend({
      id: Id,
      status: z.enum(['booked', 'seated', 'completed', 'cancelled', 'no_show']),
    }),
  )
  .output(TableBooking)
  .handler(async ({ input, context: { tx, member } }) => {
    const [moved] = await tx
      .update(tableBookings)
      .set({ status: input.status, ...stampOf(input.status, new Date()) })
      .where(
        and(
          eq(tableBookings.id, input.id),
          inArray(tableBookings.status, [...STEPS[input.status]]),
        ),
      )
      .returning({
        outletId: tableBookings.outletId,
        tableIds: tableBookings.tableIds,
        partySize: tableBookings.partySize,
      });

    if (!moved) {
      const { status } = await loadBooking(tx, input.id);

      throw fail('WRONG_STATUS', `The booking is ${status}, it can't be ${input.status} now`, {
        status,
      });
    }

    if (input.status === 'seated') {
      const checkId = await seatCheck(tx, member, {
        outletId: moved.outletId,
        tableId: moved.tableIds[0] ?? null,
        covers: Math.min(moved.partySize, 100),
      });

      await tx.update(tableBookings).set({ checkId }).where(eq(tableBookings.id, input.id));
    }

    return loadBooking(tx, input.id);
  });

export const tableBookingProcedures = {
  list,
  get,
  free: freeProcedure,
  create,
  update,
  setStatus,
};
