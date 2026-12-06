import { and, eq, getTableColumns, gt, inArray, lt, ne, or, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { properties } from '#/db/schema/property.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { outletHalls, outlets, outletTables } from '#/db/schema/restaurant.ts';
import { tableBookings } from '#/db/schema/tableBookings.ts';
import { timeIn } from '#/lib/dates.ts';
import { fail, found } from '#/lib/errors.ts';
import { Id } from '#/lib/validation.ts';
import { lockHall } from './floor.ts';

const { orgId: _bookingOrg, ...bookingColumns } = getTableColumns(tableBookings);

/** A booking lasts at most this long. */
const MAX_MINUTES = 12 * 60;

/** Bookings that hold their tables. */
export const HOLDING = ['requested', 'booked', 'seated'] as const;

/** Where and when a booking is: tables of one hall, or the whole hall. */
/** Tables of a booking, each once. */
export const TableIds = z
  .array(Id)
  .max(50)
  .transform((ids) => [...new Set(ids)]);

export const Place = z.object({
  hallId: Id,
  tableIds: TableIds.default([]),
  wholeHall: z.boolean().default(false),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date(),
});

export type Place = z.infer<typeof Place>;

const GuestFields = z.object({
  guestName: z.string().trim().min(1).max(120),
  guestPhone: z.string().trim().min(3).max(40),
  guestEmail: z.union([z.literal(''), z.email().max(200)]),
  partySize: z.int().min(1).max(500),
  note: z.string().trim().max(1000),
  reservationId: Id.nullable(),
});

/** Who the booking is for; the email, note and stay may be left out. */
export const Guest = GuestFields.extend({
  guestEmail: GuestFields.shape.guestEmail.default(''),
  note: GuestFields.shape.note.default(''),
  reservationId: GuestFields.shape.reservationId.default(null),
});

/** The guest's details a change sends: only those that change. */
export const GuestChanges = GuestFields.partial();

/** A booking with its hall's name, its tables' names and its outlet's, as staff read it. */
const bookingSelect = {
  ...bookingColumns,
  outletName: outlets.name,
  hallName: outletHalls.name,
  tableNames: sql<string[]>`array(
    select ${outletTables.name} from ${outletTables}
    where ${outletTables.id} = any(${tableBookings.tableIds}) order by ${outletTables.name}
  )`,
};

export const TableBooking = createSelectSchema(tableBookings)
  .omit({ orgId: true })
  .extend({ outletName: z.string(), hallName: z.string(), tableNames: z.array(z.string()) });

export const selectBookings = (tx: Tx) =>
  tx
    .select(bookingSelect)
    .from(tableBookings)
    .innerJoin(outlets, eq(outlets.id, tableBookings.outletId))
    .innerJoin(outletHalls, eq(outletHalls.id, tableBookings.hallId));

export const loadBooking = async (tx: Tx, id: string) =>
  found((await selectBookings(tx).where(eq(tableBookings.id, id)))[0], 'table_booking');

const minutesOf = (time: string) => {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);

  return hours * 60 + minutes;
};

/**
 * Whether a booking falls inside the outlet's hours, at its property's time zone. Hours that
 * close after midnight (18:00 to 02:00) hold a booking that ends after it; the same time to open
 * and close is round the clock.
 */
export const withinHours = (
  outlet: { opensAt: string; closesAt: string; timezone: string },
  startsAt: Date,
  endsAt: Date,
) => {
  if (outlet.opensAt === outlet.closesAt) return true;

  const opens = minutesOf(outlet.opensAt);
  const closes = minutesOf(outlet.closesAt) + (outlet.closesAt < outlet.opensAt ? 1440 : 0);
  const local = minutesOf(timeIn(outlet.timezone, startsAt));
  // A start before opening is taken as the next day's, so every start is at or after opening.
  const start = local < opens ? local + 1440 : local;
  const length = (endsAt.getTime() - startsAt.getTime()) / 60_000;

  return start + length <= closes;
};

/** The outlet a booking is at, with its hours and its property's time zone. */
export const outletHours = async (tx: Tx, outletId: string) =>
  found(
    (
      await tx
        .select({
          id: outlets.id,
          propertyId: outlets.propertyId,
          opensAt: outlets.opensAt,
          closesAt: outlets.closesAt,
          bookingMinutes: outlets.bookingMinutes,
          timezone: properties.timezone,
        })
        .from(outlets)
        .innerJoin(properties, eq(properties.id, outlets.propertyId))
        .where(and(eq(outlets.id, outletId), eq(outlets.active, true)))
    )[0],
    'outlet',
  );

/** Refuses a time that ends before it starts, lasts too long or falls outside the outlet's hours. */
const checkTimes = (
  place: Pick<Place, 'startsAt' | 'endsAt'>,
  outlet: Awaited<ReturnType<typeof outletHours>>,
) => {
  const minutes = (place.endsAt.getTime() - place.startsAt.getTime()) / 60_000;

  if (minutes <= 0) throw fail('ENDS_BEFORE_START', 'A booking ends after it starts');

  if (minutes > MAX_MINUTES) {
    throw fail('TOO_LONG', `A booking lasts at most ${MAX_MINUTES} minutes`, {
      max: MAX_MINUTES,
    });
  }

  if (!withinHours(outlet, place.startsAt, place.endsAt)) {
    throw fail('SERVICE_CLOSED', `The outlet is open ${outlet.opensAt} to ${outlet.closesAt}`, {
      opensAt: outlet.opensAt,
      closesAt: outlet.closesAt,
    });
  }
};

/** Refuses tables at another property's outlet: a booking stays in its hall's property. */
const refuseOtherProperty = async (tx: Tx, tableIds: string[], propertyId: string) => {
  const [stranger] = await tx
    .select({ id: outletTables.id })
    .from(outletTables)
    .innerJoin(outlets, eq(outlets.id, outletTables.outletId))
    .where(and(inArray(outletTables.id, tableIds), ne(outlets.propertyId, propertyId)))
    .limit(1);

  if (stranger) {
    throw fail('WRONG_PROPERTY', 'A table is in another property', { field: 'tableIds' });
  }
};

/**
 * The hall, locked so its bookings are checked one at a time, with its outlet's hours, and the
 * tables asked for, which stand in it. A booking names tables, or the whole of a bookable hall.
 */
const lockPlace = async (tx: Tx, place: Place) => {
  const room = await lockHall(tx, place.hallId);

  if (place.wholeHall === place.tableIds.length > 0 || (place.wholeHall && !room.bookable)) {
    throw fail('WRONG_PLACE', 'Book tables, or the whole of a hall guests book whole');
  }

  const standing = await tx
    .select({ id: outletTables.id })
    .from(outletTables)
    .where(
      and(
        eq(outletTables.hallId, room.id),
        eq(outletTables.active, true),
        inArray(outletTables.id, place.tableIds),
      ),
    );

  const outlet = await outletHours(tx, room.outletId);

  if (standing.length !== place.tableIds.length) {
    await refuseOtherProperty(tx, place.tableIds, outlet.propertyId);

    throw fail('NOT_FOUND', `A table is not in ${room.name}`, { record: 'outlet_table' });
  }

  return { hall: room, outlet };
};

/** Refuses a booking that would hold a table or the hall another holds at the same time. */
const refuseClash = async (tx: Tx, place: Place, except?: string) => {
  const [clash] = await selectBookings(tx)
    .where(
      and(
        eq(tableBookings.hallId, place.hallId),
        inArray(tableBookings.status, [...HOLDING]),
        lt(tableBookings.startsAt, place.endsAt),
        gt(tableBookings.endsAt, place.startsAt),
        place.wholeHall
          ? undefined
          : or(
              eq(tableBookings.wholeHall, true),
              sql`${tableBookings.tableIds} && ${sql.param(place.tableIds)}::text[]`,
            ),
        except ? ne(tableBookings.id, except) : undefined,
      ),
    )
    .orderBy(tableBookings.startsAt)
    .limit(1);

  if (clash) {
    const what = clash.wholeHall ? clash.hallName : clash.tableNames.join(', ');

    throw fail('TABLE_TAKEN', `${what} is booked then`, { tables: what });
  }
};

/** Refuses naming a guest who stays at another property than the outlet's. */
export const checkStay = async (
  tx: Tx,
  propertyId: string,
  reservationId: string | null | undefined,
) => {
  if (!reservationId) return;

  const [stay] = await tx
    .select({ propertyId: reservations.propertyId })
    .from(reservations)
    .where(eq(reservations.id, reservationId));

  if (found(stay, 'reservation').propertyId !== propertyId) {
    throw fail('WRONG_PROPERTY', 'The guest stays at another property', {
      field: 'reservationId',
    });
  }
};

/**
 * Checks a place and time can be booked, and the guest's stay, if named, is at the same property;
 * gives its hall and outlet.
 */
export const checkPlace = async (
  tx: Tx,
  place: Place & { reservationId?: string | null },
  except?: string,
) => {
  const held = await lockPlace(tx, place);

  checkTimes(place, held.outlet);
  await checkStay(tx, held.outlet.propertyId, place.reservationId);
  await refuseClash(tx, place, except);

  return held;
};
