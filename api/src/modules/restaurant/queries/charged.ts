import { and, eq, inArray, or, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { folioItems } from '#/db/schema/folios.ts';
import { SYSTEM_SOURCES } from '#/modules/folios/models/model.ts';

/** The original bill stays the same when the hotel changes its tax or moves a charge to another folio. */
export const chargedTotal = async (tx: Tx, checkId: string, lineIds: string[]) => {
  const source = sql<string>`split_part(${folioItems.sourceId}, ':part:', 1)`;

  const [result] = await tx
    .select({
      due: sql<number>`coalesce(sum(${folioItems.amount}), 0)`.mapWith(Number),
      tax: sql<number>`coalesce(sum(${folioItems.taxAmount}), 0)`.mapWith(Number),
    })
    .from(folioItems)
    .where(
      or(
        and(eq(folioItems.sourceType, SYSTEM_SOURCES.checkLine), inArray(source, lineIds)),
        and(eq(folioItems.sourceType, SYSTEM_SOURCES.discount), eq(source, checkId)),
      ),
    );

  return { due: result?.due ?? 0, tax: result?.tax ?? 0 };
};
