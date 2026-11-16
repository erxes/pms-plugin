import {
  compileFilter,
  escapeLike,
  type FilterFields,
  FilterParam,
} from '@erxes/plugin-sdk/filter';
import { and, type Column, ilike, or, type SQL } from 'drizzle-orm';
import { z } from 'zod';

export type { FilterFields };

export const Narrow = z.object({
  search: z.string().trim().max(200).optional(),
  filter: FilterParam.optional(),
});

export type Narrow = z.infer<typeof Narrow>;

export const narrowed = (
  input: Narrow,
  by: { fields: FilterFields; search: (Column | SQL)[]; userId: string },
) =>
  and(
    input.search
      ? or(...by.search.map((column) => ilike(column, `%${escapeLike(input.search ?? '')}%`)))
      : undefined,
    compileFilter(by.fields, input.filter, { me: by.userId }),
  );
