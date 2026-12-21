import { coreAnswered, passCoreError } from '@erxes/plugin-sdk';
import { and, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { PLUGIN } from '#/config.ts';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { checkLines, checks } from '#/db/schema/checks.ts';
import { folioItems } from '#/db/schema/folios.ts';
import { outletItems, outlets } from '#/db/schema/restaurant.ts';
import { serviceOrders, services } from '#/db/schema/services.ts';
import { inOrder } from '#/lib/sequence.ts';
import { logger } from '#/runtime/logger.ts';
import { queueFolio } from '#/modules/accounting/queue.ts';
import { lockFolio, SYSTEM_SOURCES } from '#/modules/folios/models/model.ts';
import type { StockDoc } from './lines.ts';

// A check or a service order open since before PMS kept its stock in core has goods with no
// place: core never heard of them, and their outlet's stock is at the place the outlet names.
// Before such a document goes to core its goods get their outlet's place now. Goods core did take
// from the empty place, sold before their outlet named one, stay there.

interface Row {
  id: string;
  productId: string;
  branchId: string | null;
  departmentId: string | null;
}

const at = { branchId: outlets.branchId, departmentId: outlets.departmentId };

const outletHasPlace = or(
  sql`${outlets.branchId} is not null`,
  sql`${outlets.departmentId} is not null`,
);

const checkRows = (tx: Tx, checkId: string): Promise<Row[]> =>
  tx
    .select({ id: checkLines.id, productId: checkLines.productId, ...at })
    .from(checkLines)
    .innerJoin(checks, eq(checks.id, checkLines.checkId))
    .innerJoin(outletItems, eq(outletItems.id, checkLines.itemId))
    .innerJoin(outlets, eq(outlets.id, checks.outletId))
    .where(
      and(
        eq(checks.id, checkId),
        ne(checks.status, 'voided'),
        eq(outletItems.goods, true),
        isNull(checkLines.branchId),
        isNull(checkLines.departmentId),
        outletHasPlace,
      ),
    )
    .orderBy(checkLines.id);

const serviceOrderRows = (tx: Tx, orderId: string): Promise<Row[]> =>
  tx
    .select({ id: serviceOrders.id, productId: services.productId, ...at })
    .from(serviceOrders)
    .innerJoin(services, eq(services.id, serviceOrders.serviceId))
    .innerJoin(outlets, eq(outlets.id, serviceOrders.kitchenOutletId))
    .where(
      and(
        eq(serviceOrders.id, orderId),
        ne(serviceOrders.status, 'cancelled'),
        eq(services.goods, true),
        isNull(serviceOrders.branchId),
        isNull(serviceOrders.departmentId),
        outletHasPlace,
      ),
    );

const KINDS = {
  check: { rowsOf: checkRows, table: checkLines, source: SYSTEM_SOURCES.checkLine },
  serviceOrder: {
    rowsOf: serviceOrderRows,
    table: serviceOrders,
    source: SYSTEM_SOURCES.serviceOrder,
  },
};

/** The products the document already took from, or holds at, the empty place in core. */
const sentUnplaced = async (
  orgId: string,
  doc: StockDoc,
  signal: AbortSignal | undefined,
  cursor?: string,
): Promise<string[]> => {
  const { data, pageInfo } = await core.forOrg(orgId).stockMoves.list(
    {
      source: PLUGIN,
      docType: doc.docType,
      docId: doc.docId,
      branchId: '_',
      departmentId: '_',
      limit: 100,
      cursor,
    },
    { signal },
  );

  const products = data.map((move) => move.productId);

  return pageInfo.hasNextPage && pageInfo.endCursor
    ? [...products, ...(await sentUnplaced(orgId, doc, signal, pageInfo.endCursor))]
    : products;
};

/** Accounting takes the charges of these rows again, now that they name where their goods left. */
const repost = async (tx: Tx, orgId: string, source: string, ids: string[]) => {
  const charged = await tx
    .selectDistinct({ id: folioItems.folioId })
    .from(folioItems)
    .where(
      and(
        eq(folioItems.sourceType, source),
        inArray(sql`split_part(${folioItems.sourceId}, ':part:', 1)`, ids),
      ),
    )
    .orderBy(folioItems.folioId);

  await inOrder(charged, async ({ id }) => queueFolio(tx, orgId, await lockFolio(tx, id)));
};

/**
 * Gives the document's goods that have no place, and that core never took, their outlet's place
 * now. Asks core only when there are such goods; throws while it can't be reached.
 */
export const placeUnsent = async (orgId: string, doc: StockDoc, signal?: AbortSignal) => {
  if (doc.docType !== 'check' && doc.docType !== 'serviceOrder') return;

  const { rowsOf, table, source } = KINDS[doc.docType];
  const rows = await withOrg(orgId, (tx) => rowsOf(tx, doc.docId));

  if (!rows.length) return;

  const sent = new Set(await sentUnplaced(orgId, doc, signal));

  await withOrg(orgId, async (tx) => {
    const unsent = (await rowsOf(tx, doc.docId)).filter((row) => !sent.has(row.productId));
    const [first] = unsent;

    if (!first) return;

    const ids = unsent.map(({ id }) => id);

    // One document sells from one outlet, so every row gets the same place.
    await tx
      .update(table)
      .set({ branchId: first.branchId, departmentId: first.departmentId })
      .where(inArray(table.id, ids));
    await repost(tx, orgId, source, ids);
  });
};

/**
 * How long a sale at a counter waits on core: a guest is holding the goods (core's `stock`
 * skill). Past it the sale goes on and its job sends the document.
 */
export const COUNTER_WAIT_MS = 1500;

/** `placeUnsent` while a member waits: false when core says nothing in time. */
export const placeUnsentNow = async (orgId: string, doc: StockDoc) => {
  try {
    await placeUnsent(orgId, doc, AbortSignal.timeout(COUNTER_WAIT_MS));

    return true;
  } catch (error) {
    if (coreAnswered(error)) return passCoreError('stock')(error);

    logger.warn({ err: error, orgId, doc }, 'core did not answer; its job places the goods');

    return false;
  }
};
