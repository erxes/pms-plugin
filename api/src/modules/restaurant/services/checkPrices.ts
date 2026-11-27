import { asc, eq, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { checkLines, type checks } from '#/db/schema/checks.ts';
import { outletItems } from '#/db/schema/restaurant.ts';
import { loadPricing } from '#/modules/pricing/evaluate.ts';
import { lineColumns } from '../models/model.ts';
import { priceBasket } from './menuPrices.ts';

type Pricing = Awaited<ReturnType<typeof loadPricing>>;

type OpenCheck = Pick<typeof checks.$inferSelect, 'id' | 'propertyId' | 'createdAt'>;

/** Read or freeze the same calculation against the original price of every plate. */
export const quotedCheckLines = async (
  tx: Tx,
  check: OpenCheck,
  pricing?: Pricing,
  now = new Date(),
) => {
  const lines = await tx
    .select({
      ...lineColumns,
      previousPrice: checkLines.unitPrice,
      categoryId: outletItems.categoryId,
    })
    .from(checkLines)
    .innerJoin(outletItems, eq(outletItems.id, checkLines.itemId))
    .where(eq(checkLines.checkId, check.id))
    .orderBy(asc(checkLines.createdAt), asc(checkLines.id));

  return priceBasket(
    pricing ?? (await loadPricing(tx, check.propertyId, 'restaurant')),
    lines,
    check.createdAt,
    now,
  );
};

/** Called with the parent check locked. Save only prices that changed, in one UPDATE. */
export const refreshCheckPrices = async (
  tx: Tx,
  check: OpenCheck,
  pricing?: Pricing,
  now = new Date(),
) => {
  const lines = await quotedCheckLines(tx, check, pricing, now);
  const changed = lines.filter((line) => line.unitPrice !== line.previousPrice);

  if (changed.length) {
    const values = changed.map((line) => sql`(${line.id}::text, ${line.unitPrice}::bigint)`);
    await tx.execute(sql`update ${checkLines} set
      base_unit_price = coalesce(base_unit_price, unit_price), unit_price = p.price, updated_at = now()
      from (values ${sql.join(values, sql`, `)}) as p(id, price)
      where ${checkLines.id} = p.id and ${checkLines.checkId} = ${check.id}`);
  }

  return lines;
};
