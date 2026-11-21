import { z } from 'zod';

const PageLimit = z.int().min(1).max(200);

export const OptionalPage = z.object({
  cursor: z.string().optional(),
  limit: PageLimit.optional(),
});

export const Page = OptionalPage.extend({ limit: PageLimit.default(50) });

export const pageBy = <T>(rows: T[], limit: number, idOf: (row: T) => string) => {
  const page = rows.slice(0, limit);
  const last = page.at(-1);

  return { items: page, nextCursor: rows.length > limit && last ? idOf(last) : null };
};

export const pageOf = <T extends { id: string }>(rows: T[], limit: number) =>
  pageBy(rows, limit, (row) => row.id);
