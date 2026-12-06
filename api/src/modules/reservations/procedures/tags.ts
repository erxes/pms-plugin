import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { reservationTags, tags } from '#/db/schema/reservationTags.ts';
import { found } from '#/lib/errors.ts';
import { Id } from '#/lib/validation.ts';
import { reads, writes } from '#/orpc.ts';
import { ofRecord, Within } from '#/modules/access/scope.ts';
import { lockReservation } from '../models/model.ts';
import { Tag, tagColumns } from '../models/tags.ts';

const Name = z.string().trim().min(1).max(80);
const Link = Within.extend({ reservationId: Id, tagId: Id });

const listTags = reads(PERMISSIONS.reservationView)
  .route({ summary: 'List labels available for reservations, by name' })
  .input(z.object({}).default({}))
  .output(z.object({ data: z.array(Tag) }))
  .handler(async ({ context: { tx } }) => ({
    data: await tx
      .select(tagColumns)
      .from(tags)
      .orderBy(sql`lower(${tags.name})`),
  }));

const namedTag = async (tx: Tx, orgId: string, name: string) => {
  const [created] = await tx
    .insert(tags)
    .values({ orgId, name })
    .onConflictDoNothing()
    .returning(tagColumns);

  return (
    created ??
    found(
      (
        await tx
          .select(tagColumns)
          .from(tags)
          .where(sql`lower(${tags.name}) = lower(${name})`)
      )[0],
      'tag',
    )
  );
};

const addTag = writes(PERMISSIONS.reservationManage)
  .use(ofRecord('reservation', 'reservationId'))
  .route({ summary: 'Assign a reservation tag by id or create or reuse one by name' })
  .input(z.union([Link, Link.omit({ tagId: true }).extend({ name: Name })]))
  .output(Tag)
  .handler(async ({ input, context: { tx, member } }) => {
    await lockReservation(tx, input.reservationId);

    const tag =
      'name' in input
        ? await namedTag(tx, member.orgId, input.name)
        : found((await tx.select(tagColumns).from(tags).where(eq(tags.id, input.tagId)))[0], 'tag');

    await tx
      .insert(reservationTags)
      .values({ orgId: member.orgId, reservationId: input.reservationId, tagId: tag.id })
      .onConflictDoNothing();

    return tag;
  });

const removeTag = writes(PERMISSIONS.reservationManage)
  .use(ofRecord('reservation', 'reservationId'))
  .route({ summary: 'Remove a tag from a reservation' })
  .input(Link)
  .output(z.object({ ok: z.literal(true) }))
  .handler(async ({ input, context: { tx } }) => {
    await lockReservation(tx, input.reservationId);
    await tx
      .delete(reservationTags)
      .where(
        and(
          eq(reservationTags.reservationId, input.reservationId),
          eq(reservationTags.tagId, input.tagId),
        ),
      );

    return { ok: true };
  });

export const reservationTagProcedures = { listTags, addTag, removeTag };
