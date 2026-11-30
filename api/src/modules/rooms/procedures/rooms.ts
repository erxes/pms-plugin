import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, uniqueViolation } from '#/db/client.ts';
import { properties, rooms, roomTypes } from '#/db/schema/property.ts';
import { todayIn } from '#/lib/dates.ts';
import { reads, writes } from '#/orpc.ts';
import { assertNotOversold, lockRoomTypes } from '#/modules/inventory/availability.ts';
import { reservationsInRoom } from '#/modules/inventory/queries/availability.ts';
import {
  archivedField,
  type FilterFields,
  Narrow,
  narrowed,
  unlessArchived,
} from '#/modules/listFilter.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { loadRoomType } from '#/modules/properties/procedures/roomTypes.ts';
import { changesSomething, Id, NOTHING_TO_CHANGE, Short, Text } from '#/lib/validation.ts';
import { firstPageTotal, OptionalPage, pageOf, pageOutput } from '#/lib/pagination.ts';
import {
  changeRoomStatus,
  loadRoom,
  Room,
  roomColumns,
  type RoomRow,
  roomWithState,
  stateOn,
} from '../services/status.ts';
import { fail, found } from '#/lib/errors.ts';

const FOREVER = '9999-12-31';

const Fields = z.object({
  roomTypeId: Id,
  number: z.string().trim().min(1).max(30),
  building: Short.optional(),
  floor: Short.optional(),
  sellable: z.boolean().optional(),
  notes: Text.optional(),
});

const numberTaken = (number: string) => (error: unknown) => {
  if (uniqueViolation(error) === 'pms_rooms_org_property_number_key') {
    throw fail('TAKEN', `Another room has the number ${number}`, { field: 'number' });
  }

  throw error;
};

const typeIn = async (tx: Tx, roomTypeId: string, propertyId: string) => {
  const type = await loadRoomType(tx, roomTypeId);

  if (type.propertyId !== propertyId)
    throw fail('WRONG_PROPERTY', 'That room type is in another property', { field: 'roomTypeId' });

  return type;
};

export const assertNotReserved = async (tx: Tx, room: RoomRow, today: string) => {
  const [taken] = await reservationsInRoom(tx, { room, checkIn: today, checkOut: FOREVER });

  if (taken) {
    throw fail('ROOM_TAKEN', `Move ${taken.number} out of room ${room.number} first`, {
      reservationId: taken.id,
      number: taken.number,
    });
  }
};

const TODAY = sql<string>`(now() at time zone ${properties.timezone})::date`;

const FILTER: FilterFields = {
  'subject.number': { expr: rooms.number, type: 'text' },
  'subject.propertyId': { expr: rooms.propertyId, type: 'select' },
  'subject.roomTypeId': { expr: rooms.roomTypeId, type: 'select' },
  'subject.state': { expr: stateOn(TODAY), type: 'select' },
  'subject.building': { expr: rooms.building, type: 'text' },
  'subject.floor': { expr: rooms.floor, type: 'text' },
  'subject.sellable': { expr: rooms.sellable, type: 'boolean' },
  ...archivedField(rooms.archivedAt),
};

const Listed = Room.extend({ propertyName: z.string(), roomTypeName: z.string() });

const MOST_ROOMS = 2000;

const list = reads(PERMISSIONS.view)
  .route({
    summary:
      "List rooms with today's state; filter by property, room type or search; archived ones only by the archived filter; up to 2000 unless paged",
  })
  .input(
    Narrow.extend({ propertyId: Id.optional(), roomTypeId: Id.optional() })
      .extend(OptionalPage.shape)
      .default({}),
  )
  .output(pageOutput(Listed).partial({ nextCursor: true }).extend({ capped: z.boolean() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const paged = input.limit !== undefined || input.cursor !== undefined;

    const query = tx
      .select({
        ...roomColumns,
        state: stateOn(TODAY),
        propertyName: properties.name,
        roomTypeName: roomTypes.name,
      })
      .from(rooms)
      .innerJoin(properties, eq(properties.id, rooms.propertyId))
      .innerJoin(roomTypes, eq(roomTypes.id, rooms.roomTypeId))
      .where(
        and(
          input.propertyId ? eq(rooms.propertyId, input.propertyId) : undefined,
          input.roomTypeId ? eq(rooms.roomTypeId, input.roomTypeId) : undefined,
          unlessArchived(input, rooms.archivedAt),
          input.cursor
            ? sql`(${rooms.createdAt}, ${rooms.id}) < (select r.created_at, r.id from pms_rooms r where r.id = ${input.cursor})`
            : undefined,
          narrowed(input, {
            fields: FILTER,
            search: [rooms.number, rooms.building, rooms.floor],
            userId: member.userId,
          }),
        ),
      );

    const total = paged ? await firstPageTotal(tx, input.cursor, query) : {};
    const limit = paged ? (input.limit ?? 50) : MOST_ROOMS;

    const rows = await query
      .orderBy(
        ...(paged
          ? [desc(rooms.createdAt), desc(rooms.id)]
          : [asc(properties.name), asc(rooms.building), asc(rooms.floor), asc(rooms.number)]),
      )
      .limit(limit + 1);

    const capped = rows.length > limit;

    return paged
      ? { ...pageOf(rows, limit), ...total, capped }
      : { items: rows.slice(0, limit), capped };
  });

const get = reads(PERMISSIONS.view)
  .route({ summary: "Get one room by id with its state today in the property's time zone" })
  .input(z.object({ id: Id }))
  .output(Room)
  .handler(async ({ input, context: { tx } }) => {
    const room = await loadRoom(tx, input.id);
    const property = await loadProperty(tx, room.propertyId);

    return roomWithState(tx, room.id, todayIn(property.timezone));
  });

const create = writes(PERMISSIONS.roomManage)
  .route({
    summary:
      'Add a room to a property under one of its room types; the number must be unique in the property',
  })
  .input(Fields.extend({ propertyId: Id }))
  .output(Room)
  .handler(async ({ input, context: { tx, member } }) => {
    const property = await loadProperty(tx, input.propertyId);

    await typeIn(tx, input.roomTypeId, property.id);

    const [saved] = await tx
      .insert(rooms)
      .values({ ...input, orgId: member.orgId })
      .returning({ id: rooms.id })
      .catch(numberTaken(input.number));

    return roomWithState(tx, found(saved, 'room').id, todayIn(property.timezone));
  });

const createMany = writes(PERMISSIONS.roomManage)
  .route({
    summary:
      'Add up to 200 rooms of one room type at once by number; fails whole if any number is taken',
  })
  .input(
    Fields.omit({ number: true }).extend({
      propertyId: Id,
      numbers: z.array(Fields.shape.number).min(1).max(200),
    }),
  )
  .output(z.object({ count: z.int() }))
  .handler(async ({ input: { numbers, ...fields }, context: { tx, member } }) => {
    const property = await loadProperty(tx, fields.propertyId);

    await typeIn(tx, fields.roomTypeId, property.id);

    const seen = new Set<string>();

    for (const number of numbers) {
      const key = number.toLowerCase();

      if (seen.has(key)) throw fail('BATCH_TAKEN', 'Duplicate room number', { value: number });

      seen.add(key);
    }

    await lockRoomTypes(tx, [fields.roomTypeId]);

    const saved = await tx
      .insert(rooms)
      .values(numbers.map((number) => ({ ...fields, number, orgId: member.orgId })))
      .onConflictDoNothing()
      .returning({ number: rooms.number });

    const created = new Set(saved.map((room) => room.number));
    const taken = numbers.find((number) => !created.has(number));

    if (taken) throw fail('BATCH_TAKEN', 'Room number is already in use', { value: taken });

    return { count: saved.length };
  });

const update = writes(PERMISSIONS.roomManage)
  .route({
    summary:
      'Edit a room; changing its type or making it unsellable fails if it holds or would oversell bookings',
  })
  .input(Fields.partial().extend({ id: Id }).refine(changesSomething('id'), NOTHING_TO_CHANGE))
  .output(Room)
  .handler(async ({ input: { id, ...fields }, context: { tx } }) => {
    const room = await loadRoom(tx, id);

    if (room.archivedAt) throw fail('ROOM_ARCHIVED', `Room ${room.number} is archived`);

    const property = await loadProperty(tx, room.propertyId);
    const today = todayIn(property.timezone);
    const moves = fields.roomTypeId !== undefined && fields.roomTypeId !== room.roomTypeId;
    const leaves = fields.sellable === false && room.sellable;

    if (fields.roomTypeId) await typeIn(tx, fields.roomTypeId, property.id);

    if (moves || leaves) {
      await lockRoomTypes(tx, [room.roomTypeId, fields.roomTypeId]);
      await assertNotReserved(tx, room, today);
    }

    await tx
      .update(rooms)
      .set(fields)
      .where(eq(rooms.id, id))
      .catch(numberTaken(fields.number ?? ''));

    if (moves || leaves) {
      await assertNotOversold(tx, {
        propertyId: property.id,
        roomType: await loadRoomType(tx, room.roomTypeId),
        from: today,
        to: null,
      });
    }

    return roomWithState(tx, id, today);
  });

const setStatus = writes(PERMISSIONS.roomStatus)
  .route({
    summary: 'Set a vacant room to clean, dirty or inspected by hand; an occupied room is refused',
  })
  .input(
    z.object({
      id: Id,
      status: z.enum(['vacant_clean', 'vacant_dirty', 'inspected']),
      reason: Short.default(''),
    }),
  )
  .output(Room)
  .handler(async ({ input, context: { tx, member } }) => {
    const room = await loadRoom(tx, input.id);
    const property = await loadProperty(tx, room.propertyId);

    if (room.status === 'occupied') {
      throw fail(
        'ROOM_OCCUPIED',
        `Room ${room.number} is occupied: check the guest out or move them`,
      );
    }

    await changeRoomStatus(tx, member, room, {
      status: input.status,
      reason: input.reason || 'Set by hand',
    });

    return roomWithState(tx, room.id, todayIn(property.timezone));
  });

export const roomProcedures = { list, get, create, createMany, update, setStatus };
