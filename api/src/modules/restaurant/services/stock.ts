import { and, eq, inArray } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { checkLines } from '#/db/schema/checks.ts';
import { outletItems } from '#/db/schema/restaurant.ts';
import type { StockDoc } from '#/modules/stock/lines.ts';

/** A check is one core stock document: the goods on it. */
export const checkDoc = (checkId: string): StockDoc => ({ docType: 'check', docId: checkId });

/** A guest's unpaid table order reserves its goods: one core stock document. */
export const guestOrderDoc = (orderId: string): StockDoc => ({
  docType: 'guestOrder',
  docId: orderId,
});

/** Whether any of these menu lines sells goods. */
export const anyGoods = async (tx: Tx, itemIds: string[]) =>
  (await tx.$count(
    outletItems,
    and(inArray(outletItems.id, itemIds), eq(outletItems.goods, true)),
  )) > 0;

/** Whether a check line sells goods. */
export const lineSellsGoods = async (tx: Tx, lineId: string) =>
  (
    await tx
      .select({ id: checkLines.id })
      .from(checkLines)
      .innerJoin(outletItems, eq(outletItems.id, checkLines.itemId))
      .where(and(eq(checkLines.id, lineId), eq(outletItems.goods, true)))
  ).length > 0;
