import { and, asc, eq, gt, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { roomBlocks, rooms, roomTypes } from '#/db/schema/property.ts';
import { holds, reservations, stays } from '#/db/schema/reservations.ts';
import { daysBetween } from '#/lib/dates.ts';
import { reads } from '#/orpc.ts';
import { loadProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import { RoomType } from '#/modules/properties/procedures/roomTypes.ts';
import { ReservationListed, selectListed } from '#/modules/reservations/models/model.ts';
import { Room, roomColumns, stateOn } from '#/modules/rooms/services/status.ts';
import { Day, Id } from '#/lib/validation.ts';
import { nightsOfProperty } from '#/modules/inventory/queries/availability.ts';
import { Night } from '#/modules/inventory/types/availability.ts';
import { roomTypeColumns } from '../availability.ts';
import { fail } from '#/lib/errors.ts';

const grid = reads(PERMISSIONS.reservationView)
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
    }),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    const days = daysBetween(input.from, input.to);

    if (days < 1 || days > 62)
      throw fail('TOO_MANY_DAYS', 'The calendar shows 1 to 62 days', { max: 62 });

    const property = await loadProperty(tx, input.propertyId);
    const { today } = await rulesFor(tx, member, property);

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
      reservations: await selectListed(tx)
        .where(
          and(
            eq(reservations.propertyId, property.id),
            isNull(reservations.archivedAt),
            lt(reservations.checkIn, input.to),
            gt(reservations.checkOut, input.from),
            inArray(reservations.status, ['pending', 'confirmed', 'checked_in', 'checked_out']),
          ),
        )
        .orderBy(asc(reservations.checkIn), asc(reservations.id))
        .limit(5000),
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
    };
  });

export const calendarProcedures = { grid };
