import { sql, type SQLWrapper } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';

const PageLimit = z.int().min(1).max(200);

export const OptionalPage = z.object({
  cursor: z.string().optional(),
  limit: PageLimit.optional(),
});

export const Page = OptionalPage.extend({ limit: PageLimit.default(50) });

/** A page of a list; only the first page says how many rows match in all. */
export const pageOutput = <T extends z.ZodType>(item: T) =>
  z.object({
    items: z.array(item),
    nextCursor: z.string().nullable(),
    totalCount: z.int().optional(),
  });

/**
 * How many rows the list's query finds in all, before it is ordered and limited. Only the first
 * page, which has no cursor condition, counts; the pages after it leave totalCount out, as core's
 * lists do.
 */
export const firstPageTotal = async (
  tx: Tx,
  cursor: string | undefined,
  matching: SQLWrapper,
): Promise<{ totalCount?: number }> =>
  cursor === undefined ? { totalCount: await tx.$count(sql`${matching} as matching`) } : {};

export const pageBy = <T>(rows: T[], limit: number, idOf: (row: T) => string) => {
  const page = rows.slice(0, limit);
  const last = page.at(-1);

  return { items: page, nextCursor: rows.length > limit && last ? idOf(last) : null };
};

export const pageOf = <T extends { id: string }>(rows: T[], limit: number) =>
  pageBy(rows, limit, (row) => row.id);
