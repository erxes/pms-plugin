import { isDeepStrictEqual } from 'node:util';
import { and, asc, eq, isNull, type SQL, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { accountingPostings } from '#/db/schema/accounting.ts';
import { checkLines } from '#/db/schema/checks.ts';
import { folioItems, folioPayments } from '#/db/schema/folios.ts';
import { outletItems } from '#/db/schema/restaurant.ts';
import { serviceOrders, services } from '#/db/schema/services.ts';
import { reservations } from '#/db/schema/reservations.ts';
import {
  type FolioRow,
  itemColumns,
  paymentColumns,
  SYSTEM_SOURCES,
} from '#/modules/folios/models/model.ts';
import { type Posting, paymentsOf, postingHeader, salesOf } from './documents.ts';

const keyOf = ({ docType, docId, operation }: Posting) => `${docType}:${docId}:${operation}`;

/** The record a charge came from: a part moved to another folio names it before `:part:`. */
const sourceOf = (type: string) =>
  sql`${folioItems.sourceType} = ${type} and split_part(${folioItems.sourceId}, ':part:', 1)`;

/** A goods charge's place from the row that moved its goods. */
const placed = (charge: SQL, line: SQL, order: SQL) =>
  sql<
    string | null
  >`case when ${folioItems.stockOutletId} is not null then ${charge} when ${outletItems.goods} then ${line} when ${services.goods} then ${order} end`;

/**
 * Folio items with where their goods left core's stock, as the moving row saved it: a goods
 * charge's own place, a goods check line's or a goods service order's. Null for the rest.
 */
const withGoodsPlaces = (tx: Tx) =>
  tx
    .select({
      ...itemColumns,
      goods: sql<boolean>`(${folioItems.stockOutletId} is not null or coalesce(${outletItems.goods}, false) or coalesce(${services.goods}, false))`,
      roomDiscount: sql<boolean>`${reservations.id} is not null`,
      branchId: placed(
        sql`${folioItems.stockBranchId}`,
        sql`${checkLines.branchId}`,
        sql`${serviceOrders.branchId}`,
      ),
      departmentId: placed(
        sql`${folioItems.stockDepartmentId}`,
        sql`${checkLines.departmentId}`,
        sql`${serviceOrders.departmentId}`,
      ),
    })
    .from(folioItems)
    .leftJoin(checkLines, sql`${sourceOf(SYSTEM_SOURCES.checkLine)} = ${checkLines.id}`)
    .leftJoin(outletItems, eq(outletItems.id, checkLines.itemId))
    .leftJoin(serviceOrders, sql`${sourceOf(SYSTEM_SOURCES.serviceOrder)} = ${serviceOrders.id}`)
    .leftJoin(services, eq(services.id, serviceOrders.serviceId))
    .leftJoin(reservations, sql`${sourceOf(SYSTEM_SOURCES.discount)} = ${reservations.id}`);

/** Called with the folio locked. Voids, removed payments and moved lines cancel their old vouchers. */
export const queueFolio = async (tx: Tx, orgId: string, folio: FolioRow) => {
  const previous = await tx
    .select()
    .from(accountingPostings)
    .where(eq(accountingPostings.folioId, folio.id));

  const items = await withGoodsPlaces(tx)
    .where(and(eq(folioItems.folioId, folio.id), isNull(folioItems.voidedAt)))
    .orderBy(asc(folioItems.id));

  const payments = await tx
    .select(paymentColumns)
    .from(folioPayments)
    .where(eq(folioPayments.folioId, folio.id));

  const [reservation] = folio.reservationId
    ? await tx
        .select({ customerId: reservations.customerId, companyId: reservations.companyId })
        .from(reservations)
        .where(eq(reservations.id, folio.reservationId))
    : [];

  const header = postingHeader(folio, reservation);
  const current = [...salesOf(folio.id, header, items), ...paymentsOf(header, payments, previous)];
  const now = new Map(current.map((doc) => [keyOf(doc), doc]));
  const before = new Map(previous.map((doc) => [keyOf(doc), doc]));

  const changed = current.filter(
    (doc) => !isDeepStrictEqual(doc.document, before.get(keyOf(doc))?.document),
  );

  for (const row of previous) {
    if (row.document && row.docType !== 'folio_refund' && !now.has(keyOf(row))) {
      changed.push({
        docId: row.docId,
        docType: row.docType,
        operation: row.operation,
        document: null,
      });
    }
  }

  if (changed.length) {
    await tx
      .insert(accountingPostings)
      .values(changed.map((doc) => ({ ...doc, orgId, folioId: folio.id })))
      .onConflictDoUpdate({
        target: [
          accountingPostings.orgId,
          accountingPostings.docType,
          accountingPostings.docId,
          accountingPostings.operation,
        ],
        set: { document: sql`excluded.document`, version: sql`${accountingPostings.version} + 1` },
      });
  }
};
