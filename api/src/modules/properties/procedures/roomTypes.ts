import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, uniqueViolation, withOrg } from '#/db/client.ts';
import { publishChange } from '#/db/outbox.ts';
import {
  properties,
  ROOM_TYPE_OCCUPANCY,
  ROOM_TYPE_STATUSES,
  roomTypes,
} from '#/db/schema/property.ts';
import { callsCore, reads } from '#/orpc.ts';
import { roomTypeColumns } from '#/modules/inventory/availability.ts';
import { type FilterFields, Narrow, narrowed } from '#/modules/listFilter.ts';
import {
  changesSomething,
  Code,
  Id,
  Labels,
  Name,
  NOTHING_TO_CHANGE,
  Short,
  Text,
} from '#/lib/validation.ts';
import { OptionalPage, pageOf } from '#/lib/pagination.ts';
import { productCopy } from '#/modules/sync/copies.ts';
import { createProduct, updateProduct, withdrawProduct } from '#/modules/sync/core-products.ts';
import { loadProperty } from './properties.ts';
import { fail, found } from '#/lib/errors.ts';

export const RoomType = createSelectSchema(roomTypes).omit({ orgId: true, syncedAt: true });

const Fields = z.object({
  code: Code,
  name: Name,
  description: Text.optional(),
  baseOccupancy: z.int().min(1).max(50).optional(),
  maxAdults: z.int().min(1).max(50).optional(),
  maxChildren: z.int().min(0).max(50).optional(),
  maxOccupancy: z.int().min(1).max(50).optional(),
  bedConfiguration: Short.optional(),
  amenities: Labels.optional(),
  status: z.enum(ROOM_TYPE_STATUSES).optional(),
});

export const loadRoomType = async (tx: Tx, id: string) =>
  found(
    (await tx.select(roomTypeColumns).from(roomTypes).where(eq(roomTypes.id, id)))[0],
    'room_type',
  );

const codeTaken = (code: string) => (error: unknown) => {
  if (uniqueViolation(error) === 'pms_room_types_org_property_code_key') {
    throw fail('TAKEN', `Another room type has the code ${code}`, { field: 'code' });
  }

  throw error;
};

const assertOccupancy = (type: {
  baseOccupancy: number;
  maxAdults: number;
  maxOccupancy: number;
}) => {
  if (type.baseOccupancy > type.maxOccupancy || type.maxAdults > type.maxOccupancy) {
    throw fail(
      'OCCUPANCY_LIMITS',
      'The base occupancy and the adults must fit in the maximum occupancy',
    );
  }
};

const FILTER: FilterFields = {
  'subject.name': { expr: roomTypes.name, type: 'text' },
  'subject.code': { expr: roomTypes.code, type: 'text' },
  'subject.propertyId': { expr: roomTypes.propertyId, type: 'select' },
  'subject.status': { expr: roomTypes.status, type: 'select' },
  'subject.bedConfiguration': { expr: roomTypes.bedConfiguration, type: 'text' },
  'subject.maxOccupancy': { expr: roomTypes.maxOccupancy, type: 'number' },
};

const list = reads(PERMISSIONS.view)
  .input(Narrow.extend({ propertyId: Id.optional() }).extend(OptionalPage.shape).default({}))
  .output(
    z.object({
      items: z.array(RoomType.extend({ rooms: z.int(), propertyName: z.string() })),
      nextCursor: z.string().nullable().optional(),
    }),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    const paged = input.limit !== undefined || input.cursor !== undefined;

    const query = tx
      .select({
        ...roomTypeColumns,
        propertyName: properties.name,
        rooms: sql<number>`(select count(*)::int from pms_rooms r where r.room_type_id = "pms_room_types"."id" and r.sellable)`,
      })
      .from(roomTypes)
      .innerJoin(properties, eq(properties.id, roomTypes.propertyId))
      .where(
        and(
          input.propertyId ? eq(roomTypes.propertyId, input.propertyId) : undefined,
          input.cursor
            ? sql`(${roomTypes.createdAt}, ${roomTypes.id}) < (select r.created_at, r.id from pms_room_types r where r.id = ${input.cursor})`
            : undefined,
          narrowed(input, {
            fields: FILTER,
            search: [roomTypes.name, roomTypes.code],
            userId: member.userId,
          }),
        ),
      )
      .orderBy(
        ...(paged
          ? [desc(roomTypes.createdAt), desc(roomTypes.id)]
          : [asc(properties.name), asc(roomTypes.name)]),
      );

    if (!paged) return { items: await query };

    const limit = input.limit ?? 50;

    return pageOf(await query.limit(limit + 1), limit);
  });

const get = reads(PERMISSIONS.view)
  .input(z.object({ id: Id }))
  .output(RoomType)
  .handler(async ({ input, context: { tx } }) => loadRoomType(tx, input.id));

const assertCodeFree = async (tx: Tx, propertyId: string, code: string) => {
  const [taken] = await tx
    .select({ id: roomTypes.id })
    .from(roomTypes)
    .where(
      and(eq(roomTypes.propertyId, propertyId), sql`lower(${roomTypes.code}) = lower(${code})`),
    );

  if (taken) throw fail('TAKEN', `Another room type has the code ${code}`, { field: 'code' });
};

const create = callsCore(PERMISSIONS.propertyManage)
  .input(Fields.extend({ propertyId: Id }))
  .output(RoomType)
  .handler(async ({ input, context: { member } }) => {
    assertOccupancy({ ...ROOM_TYPE_OCCUPANCY, ...input });

    const property = await withOrg(member.orgId, async (tx) => {
      await assertCodeFree(tx, input.propertyId, input.code);

      return loadProperty(tx, input.propertyId);
    });

    const product = await createProduct(member.orgId, {
      unit: 'night',
      price: 0,
      name: input.name,
      description: input.description,
      currency: property.currency,
    });

    const saving = withOrg(member.orgId, async (tx) => {
      const [saved] = await tx
        .insert(roomTypes)
        .values({ ...input, ...productCopy(product), productId: product.id, orgId: member.orgId })
        .returning(roomTypeColumns)
        .catch(codeTaken(input.code));

      const type = found(saved, 'room_type');

      await publishChange(tx, member, {
        entityType: 'room_type',
        entityId: type.id,
        summary: `${type.name} was added`,
      });

      return type;
    });

    // The night product was made first: a room type that was not saved must not leave it behind.
    return saving.catch(async (error: unknown) => {
      await withdrawProduct(member.orgId, product.id);

      throw error;
    });
  });

const update = callsCore(PERMISSIONS.propertyManage)
  .input(Fields.partial().extend({ id: Id }).refine(changesSomething('id'), NOTHING_TO_CHANGE))
  .output(RoomType)
  .handler(async ({ input: { id, ...fields }, context: { member } }) => {
    const before = await withOrg(member.orgId, (tx) => loadRoomType(tx, id));

    assertOccupancy({ ...before, ...fields });

    const renamed =
      (fields.name !== undefined && fields.name !== before.name) ||
      (fields.description !== undefined && fields.description !== before.description);

    const product =
      renamed && before.productId
        ? await updateProduct(member.orgId, before.productId, {
            name: fields.name,
            description: fields.description,
          })
        : null;

    return withOrg(member.orgId, async (tx) => {
      const [saved] = await tx
        .update(roomTypes)
        .set({ ...fields, ...(product && productCopy(product)) })
        .where(eq(roomTypes.id, id))
        .returning(roomTypeColumns)
        .catch(codeTaken(fields.code ?? ''));

      const type = found(saved, 'room_type');

      await publishChange(tx, member, {
        entityType: 'room_type',
        entityId: type.id,
        summary: `${type.name} was changed`,
        changes: fields,
      });

      return type;
    });
  });

export const roomTypeProcedures = { list, get, create, update };
