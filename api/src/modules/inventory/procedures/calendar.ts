import { and, asc, eq, gt, inArray, isNull, lt, notExists, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { roomBlocks, rooms, roomTypes } from '#/db/schema/property.ts';
import { holds, reservations, stays } from '#/db/schema/reservations.ts';
import { daysBetween } from '#/lib/dates.ts';
import { reads } from '#/orpc.ts';
import { inProperty, ofRecord, Within } from '#/modules/access/scope.ts';
import { loadProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import { RoomType } from '#/modules/properties/procedures/roomTypes.ts';
import {
  databaseNow,
  keepsItsRoom,
  ReservationListed,
  selectListed,
} from '#/modules/reservations/models/model.ts';
import { Room, roomColumns, stateOn } from '#/modules/rooms/services/status.ts';
import { Day, Id } from '#/lib/validation.ts';
import {
  blocksInRoom,
  nextHoldChange,
  nightsOfProperty,
  reservationsInRoom,
} from '#/modules/inventory/queries/availability.ts';
import { Night } from '#/modules/inventory/types/availability.ts';
import { roomTypeColumns } from '../availability.ts';
import { fail } from '#/lib/errors.ts';
import { NoteMark, noteMarksOf } from '#/modules/notes/services/marks.ts';

/** The reservations on the chart's nights, from the first check-in. */
const bookedIn = (tx: Tx, range: { propertyId: string; from: string; to: string }) =>
  selectListed(tx)
    .where(
      and(
        eq(reservations.propertyId, range.propertyId),
        isNull(reservations.archivedAt),
        lt(reservations.checkIn, range.to),
        gt(reservations.checkOut, range.from),
        inArray(reservations.status, ['pending', 'confirmed', 'checked_in', 'checked_out']),
      ),
    )
    .orderBy(asc(reservations.checkIn), asc(reservations.id))
    .limit(5000);

const grid = reads(PERMISSIONS.reservationView)
  .use(inProperty())
  .route({
    summary:
      'Get the room calendar of a property for 1 to 62 days (YYYY-MM-DD): rooms, reservations, blocks, holds',
  })
  .input(z.object({ propertyId: Id, from: Day, to: Day }))
  .output(
    z.object({
      today: z.string(),
      roomTypes: z.array(RoomType),
      rooms: z.array(Room),
      reservations: z.array(ReservationListed),
      blocks: z.array(
        z.object({
          id: z.string(),
          roomId: z.string(),
          kind: z.string(),
          fromDate: z.string(),
          toDate: z.string().nullable(),
          reason: z.string(),
        }),
      ),
      holds: z.array(
        z.object({
          id: z.string(),
          roomTypeId: z.string(),
          checkIn: z.string(),
          checkOut: z.string(),
          expiresAt: z.date(),
        }),
      ),
      nights: z.array(Night),
      /** The stay of each guest in house, so the chart moves or extends it. */
      stays: z.array(z.object({ id: z.string(), reservationId: z.string() })),
      /** The reservations with notes of their own or of their group, by id. */
      noteMarks: z.record(z.string(), NoteMark),
      /** Milliseconds until a hold on these days stops keeping rooms, or null. */
      nextChangeIn: z.int().nullable(),
    }),
  )
  .handler(async ({ input, context: { tx } }) => {
    const days = daysBetween(input.from, input.to);

    if (days < 1 || days > 62)
      throw fail('TOO_MANY_DAYS', 'The calendar shows 1 to 62 days', { max: 62 });

    const property = await loadProperty(tx, input.propertyId);
    const { today } = await rulesFor(tx, property);

    const booked = await bookedIn(tx, { propertyId: property.id, from: input.from, to: input.to });

    const marks = await noteMarksOf(
      tx,
      booked.map(({ id }) => id),
    );

    return {
      today,
      roomTypes: await tx
        .select(roomTypeColumns)
        .from(roomTypes)
        .where(eq(roomTypes.propertyId, property.id))
        .orderBy(asc(roomTypes.name)),
      rooms: await tx
        .select({ ...roomColumns, state: stateOn(today) })
        .from(rooms)
        .where(and(eq(rooms.propertyId, property.id), isNull(rooms.archivedAt)))
        .orderBy(asc(rooms.building), asc(rooms.floor), asc(rooms.number))
        .limit(2000),
      reservations: booked,
      blocks: await tx
        .select({
          id: roomBlocks.id,
          roomId: roomBlocks.roomId,
          kind: roomBlocks.kind,
          fromDate: roomBlocks.fromDate,
          toDate: roomBlocks.toDate,
          reason: roomBlocks.reason,
        })
        .from(roomBlocks)
        .innerJoin(rooms, eq(rooms.id, roomBlocks.roomId))
        .where(
          and(
            eq(rooms.propertyId, property.id),
            isNull(rooms.archivedAt),
            isNull(roomBlocks.releasedAt),
            lt(roomBlocks.fromDate, input.to),
            or(isNull(roomBlocks.toDate), gt(roomBlocks.toDate, input.from)),
          ),
        ),
      holds: await tx
        .select({
          id: holds.id,
          roomTypeId: holds.roomTypeId,
          checkIn: holds.checkIn,
          checkOut: holds.checkOut,
          expiresAt: holds.expiresAt,
        })
        .from(holds)
        .where(
          and(
            eq(holds.propertyId, property.id),
            eq(holds.status, 'active'),
            gt(holds.expiresAt, sql`now()`),
            lt(holds.checkIn, input.to),
            gt(holds.checkOut, input.from),
          ),
        ),
      nights: await nightsOfProperty(tx, {
        propertyId: property.id,
        from: input.from,
        to: input.to,
      }),
      stays: await tx
        .select({ id: stays.id, reservationId: stays.reservationId })
        .from(stays)
        .where(and(eq(stays.propertyId, property.id), eq(stays.status, 'in_house'))),
      noteMarks: Object.fromEntries(marks),
      nextChangeIn: await nextHoldChange(tx, { ...input, propertyId: property.id }),
    };
  });

const assignableRooms = reads(PERMISSIONS.reservationManage)
  .use(ofRecord('reservation', 'reservationId'))
  .route({ summary: 'List rooms of the booked type free for the whole reservation' })
  .input(Within.extend({ reservationId: Id }))
  .output(z.array(z.object({ id: Id, number: z.string(), state: Room.shape.state })))
  .handler(async ({ input, context: { tx } }) => {
    const [booking] = await tx
      .select()
      .from(reservations)
      .where(and(eq(reservations.id, input.reservationId), isNull(reservations.archivedAt)));

    if (!booking || booking.roomId || !['pending', 'confirmed'].includes(booking.status)) return [];

    const { propertyId, roomTypeId, checkIn, checkOut } = booking;
    const exceptReservationId = booking.id;

    if (keepsItsRoom(booking, await databaseNow(tx))) {
      const nights = await nightsOfProperty(tx, {
        propertyId,
        roomTypeIds: [roomTypeId],
        from: checkIn,
        to: checkOut,
        exceptReservationId,
      });

      if (nights.some((night) => night.available < 1)) return [];
    }

    const property = await loadProperty(tx, propertyId);
    const { today } = await rulesFor(tx, property);
    const wanted = { room: { id: rooms.id }, checkIn, checkOut, exceptReservationId };

    return tx
      .select({ id: rooms.id, number: rooms.number, state: stateOn(today) })
      .from(rooms)
      .where(
        and(
          eq(rooms.propertyId, propertyId),
          eq(rooms.roomTypeId, roomTypeId),
          eq(rooms.sellable, true),
          isNull(rooms.archivedAt),
          notExists(reservationsInRoom(tx, wanted)),
          notExists(blocksInRoom(tx, wanted)),
        ),
      )
      .orderBy(asc(rooms.number), asc(rooms.id));
  });

export const calendarProcedures = { grid, assignableRooms };
