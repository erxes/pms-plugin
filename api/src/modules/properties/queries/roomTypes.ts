import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { properties, rooms, roomTypes } from '#/db/schema/property.ts';
import { firstPageTotal, OptionalPage, pageOf } from '#/lib/pagination.ts';
import { Id } from '#/lib/validation.ts';
import { roomTypeColumns } from '#/modules/inventory/availability.ts';
import { type FilterFields, Narrow, narrowed } from '#/modules/listFilter.ts';
import { countsOf, roomCountsBy } from './roomCounts.ts';

export const RoomTypeList = Narrow.extend({ propertyId: Id }).extend(OptionalPage.shape);

const FILTER: FilterFields = {
  'subject.name': { expr: roomTypes.name, type: 'text' },
  'subject.code': { expr: roomTypes.code, type: 'text' },
  'subject.status': { expr: roomTypes.status, type: 'select' },
  'subject.bedConfiguration': { expr: roomTypes.bedConfiguration, type: 'text' },
  'subject.maxOccupancy': { expr: roomTypes.maxOccupancy, type: 'number' },
};

/** A property's room types with their property's name and room counts, paged when asked. */
export const listRoomTypes = async (
  tx: Tx,
  input: z.infer<typeof RoomTypeList>,
  userId: string,
) => {
  const paged = input.limit !== undefined || input.cursor !== undefined;

  const counts = roomCountsBy(tx, rooms.roomTypeId, eq(rooms.propertyId, input.propertyId));

  const query = tx
    .select({ ...roomTypeColumns, propertyName: properties.name, ...countsOf(counts) })
    .from(roomTypes)
    .innerJoin(properties, eq(properties.id, roomTypes.propertyId))
    .leftJoin(counts, eq(counts.ownerId, roomTypes.id))
    .where(
      and(
        eq(roomTypes.propertyId, input.propertyId),
        input.cursor
          ? sql`(${roomTypes.createdAt}, ${roomTypes.id}) < (select r.created_at, r.id from pms_room_types r where r.id = ${input.cursor})`
          : undefined,
        narrowed(input, { fields: FILTER, search: [roomTypes.name, roomTypes.code], userId }),
      ),
    );

  if (!paged) return { items: await query.orderBy(asc(properties.name), asc(roomTypes.name)) };

  const limit = input.limit ?? 50;
  const total = await firstPageTotal(tx, input.cursor, query);

  const rows = await query.orderBy(desc(roomTypes.createdAt), desc(roomTypes.id)).limit(limit + 1);

  return { ...pageOf(rows, limit), ...total };
};
