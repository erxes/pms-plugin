import { sql } from 'drizzle-orm';
import { date, foreignKey, index, text, timestamp, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { base, money, quantity, table } from '../table.ts';
import { PAYMENT_METHODS, properties } from './property.ts';
import { reservations } from './reservations.ts';

/** How a folio was paid: the desk's methods, and `ota` for money an OTA took and pays on. */
export const FOLIO_PAYMENT_METHODS = [...PAYMENT_METHODS, 'ota'] as const;

export const CASH_POINTS = ['reception', 'restaurant'] as const;

export const FOLIO_STATUSES = ['open', 'closed'] as const;
export const ITEM_KINDS = ['room', 'service', 'fee', 'adjustment', 'discount'] as const;

export const PAYMENT_STATUSES = [
  'pending',
  'paid',
  'refunded',
  'cancelled',
  'expired',
  'failed',
] as const;

export const folios = table(
  'folios',
  {
    ...base(),
    number: text().notNull(),
    propertyId: text().notNull(),
    // A room's personal folio has a reservation. A group's master folio has the group instead.
    reservationId: text(),
    groupId: text(),
    currency: text().notNull(),
    status: text({ enum: FOLIO_STATUSES }).notNull().default('open'),
    closedAt: timestamp({ withTimezone: true }),
    closedBy: text(),
  },
  (t) => [
    uniqueIndex('pms_folios_org_property_number_key').on(t.orgId, t.propertyId, t.number),
    uniqueIndex('pms_folios_org_reservation_key').on(t.orgId, t.reservationId),
    uniqueIndex('pms_folios_org_group_key').on(t.orgId, t.propertyId, t.groupId),
    index('pms_folios_org_property_idx').on(t.orgId, t.propertyId, t.status, t.createdAt.desc()),
    unique('pms_folios_org_id_key').on(t.orgId, t.id),
    foreignKey({
      name: 'pms_folios_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }),
    foreignKey({
      name: 'pms_folios_reservation_fk',
      columns: [t.orgId, t.reservationId],
      foreignColumns: [reservations.orgId, reservations.id],
    }),
  ],
);

export const folioItems = table(
  'folio_items',
  {
    ...base(),
    folioId: text().notNull(),
    kind: text({ enum: ITEM_KINDS }).notNull().default('service'),
    description: text().notNull(),
    serviceDate: date({ mode: 'string' }).notNull(),
    quantity: quantity().notNull().default(1),
    unitPrice: money().notNull(),
    taxAmount: money().notNull().default(0),
    amount: money().notNull(),
    productId: text(),
    sourceType: text(),
    sourceId: text(),
    voidedAt: timestamp({ withTimezone: true }),
    voidedBy: text(),
    voidReason: text(),
    createdBy: text().notNull(),
  },
  (t) => [
    index('pms_folio_items_org_folio_idx').on(t.orgId, t.folioId, t.serviceDate),
    uniqueIndex('pms_folio_items_org_source_key')
      .on(t.orgId, t.sourceType, t.sourceId)
      .where(
        sql`${t.sourceType} is not null and ${t.sourceId} is not null and ${t.voidedAt} is null`,
      ),
    foreignKey({
      name: 'pms_folio_items_folio_fk',
      columns: [t.orgId, t.folioId],
      foreignColumns: [folios.orgId, folios.id],
    }),
  ],
);

export const folioPayments = table(
  'folio_payments',
  {
    ...base(),
    folioId: text().notNull(),
    method: text({ enum: FOLIO_PAYMENT_METHODS }).notNull().default('invoice'),
    invoiceId: text(),
    reference: text().notNull().default(''),
    amount: money().notNull(),
    paidAmount: money().notNull().default(0),
    refundedAmount: money().notNull().default(0),
    status: text({ enum: PAYMENT_STATUSES }).notNull().default('pending'),
    idempotencyKey: text(),
    createdBy: text().notNull(),
    // Payments taken in one confirmation share one eBarimt receipt: the first payment's id.
    receiptGroupId: text().notNull(),
    // Null: recorded before receipts were issued from payments, or never eligible for one.
    receiptRequestedAt: timestamp({ withTimezone: true }),
    // Core's recorded invoice its receipt was issued from, shared by the group.
    receiptInvoiceId: text(),
    // Why core refused to issue it, until it is issued.
    receiptError: text(),
  },
  (t) => [
    uniqueIndex('pms_folio_payments_org_folio_idempotency_key').on(
      t.orgId,
      t.folioId,
      t.idempotencyKey,
    ),
    uniqueIndex('pms_folio_payments_org_invoice_key')
      .on(t.orgId, t.invoiceId)
      .where(sql`${t.invoiceId} is not null`),
    index('pms_folio_payments_org_folio_idx').on(t.orgId, t.folioId),
    unique('pms_folio_payments_org_id_key').on(t.orgId, t.id),
    index('pms_folio_payments_receipt_group_idx').on(t.orgId, t.receiptGroupId),
    foreignKey({
      name: 'pms_folio_payments_folio_fk',
      columns: [t.orgId, t.folioId],
      foreignColumns: [folios.orgId, folios.id],
    }),
  ],
);

/** A hand-recorded refund, including one paid out before the property opened its first shift. */
export const folioRefunds = table(
  'folio_refunds',
  {
    ...base(),
    paymentId: text().notNull(),
    idempotencyKey: text(),
    amount: money().notNull(),
    reason: text().notNull(),
    actorId: text().notNull(),
    cashAt: text({ enum: CASH_POINTS }),
  },
  (t) => [
    uniqueIndex('pms_folio_refunds_org_payment_request_key').on(
      t.orgId,
      t.paymentId,
      t.idempotencyKey,
    ),
    foreignKey({
      name: 'pms_folio_refunds_payment_fk',
      columns: [t.orgId, t.paymentId],
      foreignColumns: [folioPayments.orgId, folioPayments.id],
    }),
  ],
);
