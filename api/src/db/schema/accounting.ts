import { sql } from 'drizzle-orm';
import { foreignKey, index, integer, jsonb, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { base, table } from '../table.ts';
import { folios } from './folios.ts';

/** The document Accounting receives at /v1/postings/upsert, apart from its key and version. */
export interface FolioPosting {
  date: string;
  number: string;
  currency: string;
  parents: string[];
  customerType?: 'customer' | 'company';
  customerId?: string;
  lines?: {
    kind: string;
    productId: string | null;
    count: number;
    unitPrice: number;
    discount: number;
    amount: number;
    hasVat: boolean;
    hasCtax: boolean;
    /** Goods: the place they left, one pair (null too); left out, the rule's place. */
    branchId?: string | null;
    departmentId?: string | null;
  }[];
  payments?: { type: string; amount: number }[];
}

/** Each folio document and the last version Accounting accepted. A null document cancels it. */
export const accountingPostings = table(
  'accounting_postings',
  {
    ...base(),
    /** An undone import drops its folio; the voucher key survives to cancel it in Accounting. */
    folioId: text(),
    docType: text({ enum: ['folio_day', 'folio_payment', 'folio_refund'] }).notNull(),
    docId: text().notNull(),
    operation: text({ enum: ['sales', 'advanceIn', 'advanceOut'] }).notNull(),
    document: jsonb().$type<FolioPosting>(),
    version: integer().notNull().default(1),
    deliveredVersion: integer().notNull().default(0),
    /** The version Accounting answered 400 to. It is not sent again; a change makes a new one. */
    refusedVersion: integer(),
    refusedReason: text(),
  },
  (t) => [
    uniqueIndex('pms_accounting_postings_org_doc_key').on(t.orgId, t.docType, t.docId, t.operation),
    index('pms_accounting_postings_org_folio_idx').on(t.orgId, t.folioId),
    index('pms_accounting_postings_org_pending_idx')
      .on(t.orgId, t.updatedAt, t.id)
      .where(sql`${t.deliveredVersion} < ${t.version}`),
    foreignKey({
      name: 'pms_accounting_postings_folio_fk',
      columns: [t.orgId, t.folioId],
      foreignColumns: [folios.orgId, folios.id],
    }),
  ],
);
