import { isDeepStrictEqual } from 'node:util';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { accountingPostings } from '#/db/schema/accounting.ts';
import { folioItems, folioPayments } from '#/db/schema/folios.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { type FolioRow, itemColumns, paymentColumns } from '#/modules/folios/models/model.ts';
import { type Posting, paymentsOf, postingHeader, salesOf } from './documents.ts';

const keyOf = ({ docType, docId, operation }: Posting) => `${docType}:${docId}:${operation}`;

/** Called with the folio locked. Voids, removed payments and moved lines cancel their old vouchers. */
export const queueFolio = async (tx: Tx, orgId: string, folio: FolioRow) => {
  const previous = await tx
    .select()
    .from(accountingPostings)
    .where(eq(accountingPostings.folioId, folio.id));

  const items = await tx
    .select(itemColumns)
    .from(folioItems)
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
