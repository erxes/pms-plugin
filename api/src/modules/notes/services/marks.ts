import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { notes } from '#/db/schema/notes.ts';
import { reservations } from '#/db/schema/reservations.ts';

/** Whether a booking has notes, and whether one of them is important. */
export const NoteMark = z.enum(['important', 'note']);

export type NoteMark = z.infer<typeof NoteMark>;

/**
 * The mark of each reservation in `ids` that has notes of its own or of its group, in one query.
 * Room and guest notes leave it out: they are about the room or the person, not this booking.
 */
export const noteMarksOf = async (tx: Tx, ids: string[]) => {
  if (ids.length === 0) return new Map<string, NoteMark>();

  const rows = await tx
    .select({ id: reservations.id, important: sql<boolean>`bool_or(${notes.important})` })
    .from(reservations)
    .innerJoin(
      notes,
      or(
        and(eq(notes.subjectType, 'reservation'), eq(notes.subjectId, reservations.id)),
        and(eq(notes.subjectType, 'group'), eq(notes.subjectId, reservations.groupId)),
      ),
    )
    .where(inArray(reservations.id, ids))
    .groupBy(reservations.id);

  return new Map(
    rows.map((row): [string, NoteMark] => [row.id, row.important ? 'important' : 'note']),
  );
};
