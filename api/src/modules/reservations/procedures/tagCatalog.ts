import { and, count, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { uniqueViolation } from '#/db/client.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { reservationTags, tags } from '#/db/schema/reservationTags.ts';
import { fail, found } from '#/lib/errors.ts';
import { Id } from '#/lib/validation.ts';
import { reads, writes } from '#/orpc.ts';
import { acrossProperties } from '#/modules/access/scope.ts';
import { accessibleProperties, accessOf } from '#/modules/access/services/access.ts';
import { Narrow, searchList } from '#/modules/listFilter.ts';
import { Tag, TagColor, TagName, tagColumns } from '../models/tags.ts';

const nameTaken = (error: unknown): never => {
  if (uniqueViolation(error) === 'pms_tags_org_name_key') {
    throw fail('TAKEN', 'A tag by that name already exists', { field: 'name' });
  }

  throw error;
};

const listTags = reads(PERMISSIONS.reservationView)
  .route({
    summary: 'List labels available for reservations, by name, with how many of yours carry each',
  })
  .input(z.object({ search: Narrow.shape.search }).default({}))
  .output(
    z.object({
      data: z.array(Tag.extend({ createdAt: z.date(), reservations: z.number().int() })),
    }),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    const mine = accessibleProperties(await accessOf(tx, member), reservations.propertyId);

    return {
      data: await tx
        .select({ ...tagColumns, createdAt: tags.createdAt, reservations: count(reservations.id) })
        .from(tags)
        .leftJoin(reservationTags, eq(reservationTags.tagId, tags.id))
        .leftJoin(reservations, and(eq(reservations.id, reservationTags.reservationId), mine))
        .where(searchList(input.search, [tags.name]))
        .groupBy(tags.id)
        .orderBy(sql`lower(${tags.name})`),
    };
  });

// Tags are the organisation's, so changing the list is for a member who works in every property.
const createTag = writes(PERMISSIONS.reservationManage)
  .use(acrossProperties)
  .route({ summary: 'Add a label reservations can carry' })
  .input(z.object({ name: TagName, color: TagColor.optional() }))
  .output(Tag)
  .handler(async ({ input, context: { tx, member } }) => {
    const [tag] = await tx
      .insert(tags)
      .values({ orgId: member.orgId, name: input.name, color: input.color })
      .returning(tagColumns)
      .catch(nameTaken);

    return found(tag, 'tag');
  });

const updateTag = writes(PERMISSIONS.reservationManage)
  .use(acrossProperties)
  .route({ summary: 'Rename or recolour a label on every reservation that carries it' })
  .input(z.object({ id: Id, name: TagName.optional(), color: TagColor.optional() }))
  .output(Tag)
  .handler(async ({ input: { id, name, color }, context: { tx } }) => {
    const [tag] = await tx
      .update(tags)
      .set({ name, color, updatedAt: new Date() })
      .where(eq(tags.id, id))
      .returning(tagColumns)
      .catch(nameTaken);

    return found(tag, 'tag');
  });

const deleteTags = writes(PERMISSIONS.reservationManage)
  .use(acrossProperties)
  .route({ summary: 'Delete labels and take them off every reservation' })
  .input(z.object({ ids: z.array(Id).min(1).max(100) }))
  .output(z.object({ deleted: z.number().int() }))
  .handler(async ({ input, context: { tx } }) => {
    const deleted = await tx
      .delete(tags)
      .where(inArray(tags.id, input.ids))
      .returning({ id: tags.id });

    found(deleted[0], 'tag');

    return { deleted: deleted.length };
  });

export const tagCatalogProcedures = { listTags, createTag, updateTag, deleteTags };
