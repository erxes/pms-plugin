import { and, eq, gt, inArray, isNull, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { checkLines, checks } from '#/db/schema/checks.ts';
import { folioItems } from '#/db/schema/folios.ts';
import { guestOrders } from '#/db/schema/guestOrders.ts';
import { outletItems, outlets } from '#/db/schema/restaurant.ts';
import { OPEN_ORDER_STATUSES, serviceOrders, services } from '#/db/schema/services.ts';
import type { Place } from './places.ts';

// What each PMS record that sells goods moves in core's stock, as its saved rows make it now.
// Only products that are goods in erxes move stock (`goods` on the menu and service lines,
// `stockOutletId` on a charge); dishes, services and room nights don't. Each row moves its goods
// at the place it saved (`places.ts`), never its outlet's place now.

/** The records that are core stock documents, by the `docType` core files them under. */
export const STOCK_DOC_TYPES = ['check', 'guestOrder', 'serviceOrder', 'folioCharge'] as const;

export const StockDoc = z.object({ docType: z.enum(STOCK_DOC_TYPES), docId: z.string().min(1) });

export type StockDoc = z.infer<typeof StockDoc>;

/**
 * Goods a document takes from an outlet, at the place the row saved: `reserved` is promised to
 * an order not served yet (core's `soonOut`), else it left the shelf. No outlet: the service it
 * sells has none.
 */
export interface Line extends Place {
  productId: string;
  name: string;
  outletId: string | null;
  outlet: string | null;
  quantity: number;
  reserved: boolean;
}

const outlet = { outletId: outlets.id, outlet: outlets.name };

/** A check's goods, while it is not voided: what is on it was sold, sent to the kitchen or not. */
const checkLinesOf = async (tx: Tx, checkId: string): Promise<Line[]> => {
  const rows = await tx
    .select({
      productId: checkLines.productId,
      name: sql<string>`max(${checkLines.name})`,
      ...outlet,
      branchId: checkLines.branchId,
      departmentId: checkLines.departmentId,
      quantity: sql<number>`sum(${checkLines.quantity})`.mapWith(Number),
    })
    .from(checkLines)
    .innerJoin(checks, eq(checks.id, checkLines.checkId))
    .innerJoin(outletItems, eq(outletItems.id, checkLines.itemId))
    .innerJoin(outlets, eq(outlets.id, checks.outletId))
    .where(and(eq(checks.id, checkId), ne(checks.status, 'voided'), eq(outletItems.goods, true)))
    .groupBy(checkLines.productId, outlets.id, checkLines.branchId, checkLines.departmentId)
    .orderBy(checkLines.productId);

  return rows.map((row) => ({ ...row, reserved: false }));
};

/**
 * A guest's table order reserves its goods while it waits for its payment. Paid, its check
 * takes them; lapsed unpaid, it holds nothing.
 */
const guestOrderLinesOf = async (tx: Tx, orderId: string): Promise<Line[]> => {
  const [order] = await tx
    .select({
      lines: guestOrders.lines,
      ...outlet,
      branchId: guestOrders.branchId,
      departmentId: guestOrders.departmentId,
    })
    .from(guestOrders)
    .innerJoin(outlets, eq(outlets.id, guestOrders.outletId))
    .where(
      and(
        eq(guestOrders.id, orderId),
        eq(guestOrders.status, 'pending'),
        gt(guestOrders.expiresAt, sql`now()`),
      ),
    );

  if (!order?.lines.length) return [];

  const { lines, ...at } = order;

  const goods = new Set(
    (
      await tx
        .select({ id: outletItems.id })
        .from(outletItems)
        .where(
          and(
            inArray(outletItems.id, [...new Set(lines.map((line) => line.itemId))]),
            eq(outletItems.goods, true),
          ),
        )
    ).map(({ id }) => id),
  );

  return lines
    .filter((line) => goods.has(line.itemId))
    .map((line) => ({
      productId: line.productId,
      name: line.name,
      ...at,
      quantity: line.quantity,
      reserved: true,
    }));
};

/** An open service order reserves its goods at its kitchen outlet, a done one took them. */
const serviceOrderLinesOf = async (tx: Tx, orderId: string): Promise<Line[]> => {
  const rows = await tx
    .select({
      productId: services.productId,
      name: serviceOrders.name,
      status: serviceOrders.status,
      quantity: serviceOrders.quantity,
      outletId: serviceOrders.kitchenOutletId,
      outlet: outlets.name,
      branchId: serviceOrders.branchId,
      departmentId: serviceOrders.departmentId,
    })
    .from(serviceOrders)
    .innerJoin(services, eq(services.id, serviceOrders.serviceId))
    .leftJoin(outlets, eq(outlets.id, serviceOrders.kitchenOutletId))
    .where(
      and(
        eq(serviceOrders.id, orderId),
        ne(serviceOrders.status, 'cancelled'),
        eq(services.goods, true),
      ),
    );

  return rows.map(({ status, ...row }) => ({
    ...row,
    reserved: OPEN_ORDER_STATUSES.some((open) => open === status),
  }));
};

/** A charge for goods took them from its outlet, until it is voided. */
const chargeLinesOf = async (tx: Tx, itemId: string): Promise<Line[]> => {
  const rows = await tx
    .select({
      productId: sql<string>`${folioItems.productId}`,
      name: folioItems.description,
      ...outlet,
      branchId: folioItems.stockBranchId,
      departmentId: folioItems.stockDepartmentId,
      quantity: folioItems.quantity,
    })
    .from(folioItems)
    .innerJoin(outlets, eq(outlets.id, folioItems.stockOutletId))
    .where(
      and(
        eq(folioItems.id, itemId),
        isNull(folioItems.voidedAt),
        sql`${folioItems.productId} is not null`,
      ),
    );

  return rows.map((row) => ({ ...row, reserved: false }));
};

const LINES_OF = {
  check: checkLinesOf,
  guestOrder: guestOrderLinesOf,
  serviceOrder: serviceOrderLinesOf,
  folioCharge: chargeLinesOf,
} satisfies Record<StockDoc['docType'], (tx: Tx, id: string) => Promise<Line[]>>;

/** What the document moves now, as its saved rows make it. */
export const linesOf = (tx: Tx, doc: StockDoc) => LINES_OF[doc.docType](tx, doc.docId);

const keyOf = (line: Line) =>
  [line.productId, line.outletId ?? '', line.branchId ?? '', line.departmentId ?? ''].join('|');

/** The same goods, places and amounts, in any order. */
export const sameLines = (a: Line[], b: Line[]) => {
  const sums = (lines: Line[]) =>
    lines
      .map((line) => `${keyOf(line)}|${String(line.reserved)}|${String(line.quantity)}`)
      .toSorted()
      .join(';');

  return sums(a) === sums(b);
};
