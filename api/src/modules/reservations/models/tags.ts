import { eq, inArray, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { reservationTags, tags } from '#/db/schema/reservationTags.ts';
import { reservations } from '#/db/schema/reservations.ts';

export const tagColumns = { id: tags.id, name: tags.name, color: tags.color };
export const Tag = createSelectSchema(tags).pick({ id: true, name: true, color: true });
export const TagName = z.string().trim().min(1).max(80);

export const TagColor = z
  .string()
  .regex(/^#[0-9a-f]{6}$/i)
  .transform((color) => color.toLowerCase());

export const tagsByReservation = async (tx: Tx, ids: string[]) => {
  const rows = await tx
    .select({ reservationId: reservationTags.reservationId, tag: tagColumns })
    .from(reservationTags)
    .innerJoin(tags, eq(tags.id, reservationTags.tagId))
    .where(inArray(reservationTags.reservationId, ids))
    .orderBy(sql`lower(${tags.name})`);

  return Map.groupBy(rows, (row) => row.reservationId);
};

export const tagFilter = sql`array(
  select ${reservationTags.tagId} from ${reservationTags}
  where ${reservationTags.reservationId} = ${reservations.id}
)`;
