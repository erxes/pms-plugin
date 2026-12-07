import { and, count, eq, sql } from 'drizzle-orm';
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
import { Tag, TagName, tagColumns } from '../models/tags.ts';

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
  .input(z.object({}).default({}))
  .output(z.object({ data: z.array(Tag.extend({ reservations: z.number().int() })) }))
  .handler(async ({ context: { tx, member } }) => {
    const mine = accessibleProperties(await accessOf(tx, member), reservations.propertyId);

    return {
      data: await tx
        .select({ ...tagColumns, reservations: count(reservations.id) })
        .from(tags)
        .leftJoin(reservationTags, eq(reservationTags.tagId, tags.id))
        .leftJoin(reservations, and(eq(reservations.id, reservationTags.reservationId), mine))
        .groupBy(tags.id)
        .orderBy(sql`lower(${tags.name})`),
    };
  });

// Tags are the organisation's, so changing the list is for a member who works in every property.
const createTag = writes(PERMISSIONS.reservationManage)
  .use(acrossProperties)
  .route({ summary: 'Add a label reservations can carry' })
  .input(z.object({ name: TagName }))
  .output(Tag)
  .handler(async ({ input, context: { tx, member } }) => {
    const [tag] = await tx
      .insert(tags)
      .values({ orgId: member.orgId, name: input.name })
      .returning(tagColumns)
      .catch(nameTaken);

    return found(tag, 'tag');
  });

const renameTag = writes(PERMISSIONS.reservationManage)
  .use(acrossProperties)
  .route({ summary: 'Rename a label on every reservation that carries it' })
  .input(z.object({ id: Id, name: TagName }))
  .output(Tag)
  .handler(async ({ input, context: { tx } }) => {
    const [tag] = await tx
      .update(tags)
      .set({ name: input.name, updatedAt: new Date() })
      .where(eq(tags.id, input.id))
      .returning(tagColumns)
      .catch(nameTaken);

    return found(tag, 'tag');
  });

const deleteTag = writes(PERMISSIONS.reservationManage)
  .use(acrossProperties)
  .route({ summary: 'Delete a label and take it off every reservation' })
  .input(z.object({ id: Id }))
  .output(z.object({ ok: z.literal(true) }))
  .handler(async ({ input, context: { tx } }) => {
    found(
      (await tx.delete(tags).where(eq(tags.id, input.id)).returning({ id: tags.id }))[0],
      'tag',
    );

    return { ok: true };
  });

export const tagCatalogProcedures = { listTags, createTag, renameTag, deleteTag };
