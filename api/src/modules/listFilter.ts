import {
  compileFilter,
  escapeLike,
  type FilterFields,
  FilterParam,
} from '@erxes/plugin-sdk/filter';
import { and, type Column, ilike, isNull, or, type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';

export type { FilterFields };

export const Narrow = z.object({
  search: z.string().trim().max(200).optional(),
  filter: FilterParam.optional(),
});

export type Narrow = z.infer<typeof Narrow>;

/** A column the search matches, or a condition built from its `%…%` pattern. */
export type Searched = Column | SQL | ((pattern: string) => SQL);

export const searchList = (search: string | undefined, columns: Searched[]) => {
  if (!search) return undefined;

  const pattern = `%${escapeLike(search)}%`;

  return or(
    ...columns.map((column) =>
      typeof column === 'function' ? column(pattern) : ilike(column, pattern),
    ),
  );
};

export const narrowed = (
  input: Narrow,
  by: { fields: FilterFields; search: Searched[]; userId: string },
) =>
  and(
    searchList(input.search, by.search),
    compileFilter(by.fields, input.filter, { me: by.userId }),
  );

const ARCHIVED = 'subject.archived';

export const usesFilterField = (group: Narrow['filter'], path: string): boolean =>
  group?.rules.some((rule) =>
    'path' in rule ? rule.path === path : usesFilterField(rule, path),
  ) ?? false;

/** The filter field that shows a list's archived rows, which it hides by default. */
export const archivedField = (archivedAt: Column): FilterFields => ({
  [ARCHIVED]: { type: 'boolean', expr: sql`${archivedAt} is not null` },
});

/** Hides archived rows unless the filter asks about them. */
export const unlessArchived = (input: Narrow, archivedAt: Column) =>
  usesFilterField(input.filter, ARCHIVED) ? undefined : isNull(archivedAt);
