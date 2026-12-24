import { and, eq, inArray, type SQL, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { checks } from '#/db/schema/checks.ts';
import { discountSql, subtotalSql } from '../models/model.ts';

const int = (expr: SQL) => sql<number>`(${expr})::bigint`.mapWith(Number);

const total = sql`(${subtotalSql} - ${discountSql})`;

/**
 * A check open this long is left over, not at a table: the guests most likely left without paying.
 * The overview and the kitchen use the same 12 hours.
 */
const STALE_HOURS = 12;

/** The property's checks still open, or only those of them opened before `before`. */
export const stillOpen = (propertyId: string, before?: SQL) =>
  and(
    eq(checks.propertyId, propertyId),
    eq(checks.status, 'open'),
    before && sql`${checks.createdAt} < ${before}`,
  );

/**
 * The checks open at the property now and what they add up to, and of them the ones left open
 * for half a day or more. `outletIds` keeps to those outlets; null counts every one.
 */
export const openNow = async (tx: Tx, propertyId: string, outletIds: string[] | null) => {
  const stale = sql`${checks.createdAt} < now() - make_interval(hours => ${STALE_HOURS})`;

  const [open] = await tx
    .select({
      count: int(sql`count(*)`),
      total: int(sql`coalesce(sum(${total}), 0)`),
      staleCount: int(sql`count(*) filter (where ${stale})`),
      staleAmount: int(sql`coalesce(sum(${total}) filter (where ${stale}), 0)`),
    })
    .from(checks)
    .where(and(stillOpen(propertyId), outletIds ? inArray(checks.outletId, outletIds) : undefined));

  return open ?? { count: 0, total: 0, staleCount: 0, staleAmount: 0 };
};
