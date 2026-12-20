import type { PluginMember } from '@erxes/plugin-sdk';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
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
import { callsCore, needs, reads } from '#/orpc.ts';
import { inProperty, ofRecord, Within } from '#/modules/access/scope.ts';
import { roomTypeColumns } from '#/modules/inventory/availability.ts';
import { type FilterFields, Narrow, narrowed } from '#/modules/listFilter.ts';
import {
  changesSomething,
  Code,
  Id,
  Labels,
  Money,
  Name,
  NOTHING_TO_CHANGE,
  Short,
  Text,
} from '#/lib/validation.ts';
import { RoomTypeTranslations } from '#/lib/translations.ts';
import { firstPageTotal, OptionalPage, pageOf, pageOutput } from '#/lib/pagination.ts';
import { inOrder } from '#/lib/sequence.ts';
import { productCopy } from '#/modules/sync/copies.ts';
import { createProduct, updateProduct, withdrawProduct } from '#/modules/sync/core-products.ts';
import { loadProperty } from './properties.ts';
import { fail, found } from '#/lib/errors.ts';
import { addRooms, RoomNumbers } from '#/modules/rooms/services/addRooms.ts';
import { addOpeningPrice } from '#/modules/rates/services/openingPrice.ts';
import { assertPlanRoom } from '#/modules/access/services/limits.ts';

export const RoomType = createSelectSchema(roomTypes, { translations: RoomTypeTranslations }).omit({
  orgId: true,
  syncedAt: true,
});

const Fields = z.object({
  code: Code,
  name: Name,
  description: Text.optional(),
  baseOccupancy: z.int().min(1).max(50).optional(),
  maxAdults: z.int().min(1).max(50).optional(),
  maxChildren: z.int().min(0).max(50).optional(),
  maxOccupancy: z.int().min(1).max(50).optional(),
  bedConfiguration: Short.optional(),
  sizeSqm: z.int().min(1).max(10_000).nullable().optional(),
  amenities: Labels.optional(),
  cleaningChecklist: Labels.optional(),
  translations: RoomTypeTranslations.optional(),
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
  'subject.status': { expr: roomTypes.status, type: 'select' },
  'subject.bedConfiguration': { expr: roomTypes.bedConfiguration, type: 'text' },
  'subject.maxOccupancy': { expr: roomTypes.maxOccupancy, type: 'number' },
};

const list = reads(PERMISSIONS.view)
  .use(inProperty())
  .route({
    summary:
      "List a property's room types with the number of rooms of each type: all rooms (rooms) and those for sale (sellableRooms)",
  })
  .input(Narrow.extend({ propertyId: Id }).extend(OptionalPage.shape))
  .output(
    pageOutput(
      RoomType.extend({ rooms: z.int(), sellableRooms: z.int(), propertyName: z.string() }),
    ).partial({
      nextCursor: true,
    }),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    const paged = input.limit !== undefined || input.cursor !== undefined;

    const query = tx
      .select({
        ...roomTypeColumns,
        propertyName: properties.name,
        rooms: sql<number>`(select count(*)::int from pms_rooms r where r.room_type_id = "pms_room_types"."id" and r.archived_at is null)`,
        sellableRooms: sql<number>`(select count(*)::int from pms_rooms r where r.room_type_id = "pms_room_types"."id" and r.sellable)`,
      })
      .from(roomTypes)
      .innerJoin(properties, eq(properties.id, roomTypes.propertyId))
      .where(
        and(
          eq(roomTypes.propertyId, input.propertyId),
          input.cursor
            ? sql`(${roomTypes.createdAt}, ${roomTypes.id}) < (select r.created_at, r.id from pms_room_types r where r.id = ${input.cursor})`
            : undefined,
          narrowed(input, {
            fields: FILTER,
            search: [roomTypes.name, roomTypes.code],
            userId: member.userId,
          }),
        ),
      );

    if (!paged) return { items: await query.orderBy(asc(properties.name), asc(roomTypes.name)) };

    const limit = input.limit ?? 50;
    const total = await firstPageTotal(tx, input.cursor, query);

    const rows = await query
      .orderBy(desc(roomTypes.createdAt), desc(roomTypes.id))
      .limit(limit + 1);

    return { ...pageOf(rows, limit), ...total };
  });

const get = reads(PERMISSIONS.view)
  .use(ofRecord('roomType'))
  .route({ summary: 'Get one room type by id' })
  .input(Within.extend({ id: Id }))
  .output(RoomType)
  .handler(async ({ input, context: { tx } }) => loadRoomType(tx, input.id));

const OpeningType = Fields.extend({ rooms: RoomNumbers.optional(), price: Money.optional() });

type RoomTypeRow = typeof roomTypes.$inferInsert & { productId: string };

/** Saves the room types with their opening rooms and price, refusing a code that is taken. */
const insertRoomTypes = async (
  tx: Tx,
  member: PluginMember,
  {
    rows,
    openings,
    taken,
  }: {
    rows: RoomTypeRow[];
    openings: Map<string, z.output<typeof OpeningType>>;
    taken: (code: string) => Error;
  },
) => {
  await assertPlanRoom(tx, member, 'room_type', rows.length);

  const saved = await tx
    .insert(roomTypes)
    .values(rows)
    .onConflictDoNothing()
    .returning(roomTypeColumns);

  const created = new Set(saved.map((type) => type.code));
  const conflict = rows.find(({ code }) => !created.has(code));

  if (conflict) throw taken(conflict.code);

  await inOrder(saved, async (type) => {
    const opening = openings.get(type.code);
    const place = { propertyId: type.propertyId, roomTypeId: type.id };

    await publishChange(tx, member, {
      entityType: 'room_type',
      entityId: type.id,
      summary: `${type.name} was added`,
    });

    if (opening?.rooms) await addRooms(tx, member, place, opening.rooms);

    if (opening?.price !== undefined) await addOpeningPrice(tx, member, place, opening.price);
  });

  return saved;
};

const saveRoomTypes = async (
  member: PluginMember,
  propertyId: string,
  drafts: z.output<typeof OpeningType>[],
  batch: boolean,
) => {
  const taken = (code: string) =>
    batch
      ? fail('BATCH_TAKEN', 'Room type code is already in use', { value: code })
      : fail('TAKEN', `Another room type has the code ${code}`, { field: 'code' });

  const openings = new Map(drafts.map((draft) => [draft.code, draft]));

  if (drafts.some((type) => type.rooms)) needs(member, PERMISSIONS.roomManage, 'add rooms');

  if (drafts.some((type) => type.price !== undefined))
    needs(member, PERMISSIONS.rateManage, 'set a price');

  const codes = new Set<string>();

  for (const draft of drafts) {
    assertOccupancy({ ...ROOM_TYPE_OCCUPANCY, ...draft });
    const key = draft.code.toLowerCase();

    if (codes.has(key)) throw taken(draft.code);

    codes.add(key);
  }

  const property = await withOrg(member.orgId, async (tx) => {
    const [existing] = await tx
      .select({ code: roomTypes.code })
      .from(roomTypes)
      .where(
        and(
          eq(roomTypes.propertyId, propertyId),
          inArray(sql`lower(${roomTypes.code})`, Array.from(codes)),
        ),
      )
      .limit(1);

    if (existing) throw taken(existing.code);

    return loadProperty(tx, propertyId);
  });

  const rows: RoomTypeRow[] = [];

  try {
    await inOrder(drafts, async (draft) => {
      const product = await createProduct(member.orgId, {
        unit: 'night',
        price: 0,
        name: draft.name,
        description: draft.description,
        currency: property.currency,
      });

      rows.push({
        ...Fields.parse(draft),
        ...productCopy(product),
        productId: product.id,
        propertyId,
        orgId: member.orgId,
      });
    });

    return await withOrg(member.orgId, (tx) =>
      insertRoomTypes(tx, member, { rows, openings, taken }),
    );
  } catch (error) {
    // A refusal rolls back every room type, including the ones whose night products were made.
    await Promise.all(rows.map(({ productId }) => withdrawProduct(member.orgId, productId)));

    throw error;
  }
};

const create = callsCore(PERMISSIONS.propertyManage)
  .use(inProperty())
  .route({
    summary:
      'Create a room type and its per-night core product; optionally its rooms by number and a nightly price in minor units',
  })
  .input(OpeningType.extend({ propertyId: Id }))
  .output(RoomType)
  .handler(async ({ input: { propertyId, ...draft }, context: { member } }) => {
    const [saved] = await saveRoomTypes(member, propertyId, [draft], false);

    return found(saved, 'room_type');
  });

const createMany = callsCore(PERMISSIONS.propertyManage)
  .use(inProperty())
  .route({
    summary:
      'Create up to 50 room types in a property at once, with optional rooms and nightly prices for each type; all or none',
  })
  .input(z.object({ propertyId: Id, roomTypes: z.array(OpeningType).min(1).max(50) }))
  .output(z.object({ count: z.int() }))
  .handler(async ({ input, context: { member } }) => {
    const saved = await saveRoomTypes(member, input.propertyId, input.roomTypes, true);

    return { count: saved.length };
  });

const update = callsCore(PERMISSIONS.propertyManage)
  .use(ofRecord('roomType'))
  .route({
    summary: 'Change a room type; a new name or description also renames its product in core',
  })
  .input(
    Fields.partial()
      .extend(Within.shape)
      .extend({ id: Id })
      .refine(changesSomething('id', 'propertyId'), NOTHING_TO_CHANGE),
  )
  .output(RoomType)
  .handler(async ({ input: { id, propertyId: _property, ...fields }, context: { member } }) => {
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

export const roomTypeProcedures = { list, get, create, createMany, update };
