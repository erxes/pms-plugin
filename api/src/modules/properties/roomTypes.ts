import { asc, eq, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, uniqueViolation } from '#/db/client.ts';
import { ROOM_TYPE_STATUSES, roomTypes } from '#/db/schema/property.ts';
import { reads, writes } from '#/orpc.ts';
import { roomTypeColumns } from '../inventory/availability.ts';
import { Code, conflict, found, Id, invalid, Labels, Name, Short, Text } from '../shared.ts';
import { loadProperty } from './properties.ts';

export const RoomType = createSelectSchema(roomTypes).omit({ orgId: true });

const Fields = z.object({
  code: Code,
  name: Name,
  description: Text.default(''),
  baseOccupancy: z.int().min(1).max(50).default(2),
  maxAdults: z.int().min(1).max(50).default(2),
  maxChildren: z.int().min(0).max(50).default(0),
  maxOccupancy: z.int().min(1).max(50).default(2),
  bedConfiguration: Short.default(''),
  amenities: Labels.default([]),
  status: z.enum(ROOM_TYPE_STATUSES).default('active'),
});

export const loadRoomType = async (tx: Tx, id: string) =>
  found(
    (await tx.select(roomTypeColumns).from(roomTypes).where(eq(roomTypes.id, id)))[0],
    'No such room type',
  );

const codeTaken = (code: string) => (error: unknown) => {
  if (uniqueViolation(error) === 'pms_room_types_org_property_code_key') {
    throw conflict(`Another room type has the code ${code}`, { code: 'CODE_TAKEN' });
  }

  throw error;
};

const assertOccupancy = (type: {
  baseOccupancy: number;
  maxAdults: number;
  maxOccupancy: number;
}) => {
  if (type.baseOccupancy > type.maxOccupancy || type.maxAdults > type.maxOccupancy) {
    throw invalid('The base occupancy and the adults must fit in the maximum occupancy');
  }
};

const list = reads(PERMISSIONS.view)
  .input(z.object({ propertyId: Id }))
  .output(z.object({ items: z.array(RoomType.extend({ rooms: z.int() })) }))
  .handler(async ({ input, context: { tx } }) => ({
    items: await tx
      .select({
        ...roomTypeColumns,
        rooms: sql<number>`(select count(*)::int from pms_rooms r where r.room_type_id = "pms_room_types"."id" and r.sellable)`,
      })
      .from(roomTypes)
      .where(eq(roomTypes.propertyId, input.propertyId))
      .orderBy(asc(roomTypes.name)),
  }));

const create = writes(PERMISSIONS.propertyManage)
  .input(Fields.extend({ propertyId: Id }))
  .output(RoomType)
  .handler(async ({ input, context: { tx, member } }) => {
    assertOccupancy(input);
    await loadProperty(tx, input.propertyId);

    const [saved] = await tx
      .insert(roomTypes)
      .values({ ...input, orgId: member.orgId })
      .returning(roomTypeColumns)
      .catch(codeTaken(input.code));

    return found(saved, 'The room type was not saved');
  });

const update = writes(PERMISSIONS.propertyManage)
  .input(Fields.partial().extend({ id: Id }))
  .output(RoomType)
  .handler(async ({ input: { id, ...fields }, context: { tx } }) => {
    assertOccupancy({ ...(await loadRoomType(tx, id)), ...fields });

    const [saved] = await tx
      .update(roomTypes)
      .set(fields)
      .where(eq(roomTypes.id, id))
      .returning(roomTypeColumns)
      .catch(codeTaken(fields.code ?? ''));

    return found(saved, 'No such room type');
  });

export const roomTypeProcedures = { list, create, update };
