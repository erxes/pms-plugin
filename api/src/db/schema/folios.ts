import { sql } from 'drizzle-orm';
import {
  check,
  date,
  foreignKey,
  index,
  numeric,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { base, money, quantity, table } from '../table.ts';
import { PAYMENT_METHODS, properties } from './property.ts';
import { reservations } from './reservations.ts';
import { outlets } from './restaurant.ts';

/** How a folio was paid: the desk's methods, and `ota` for money an OTA took and pays on. */
export const FOLIO_PAYMENT_METHODS = [...PAYMENT_METHODS, 'ota'] as const;

export const FOLIO_STATUSES = ['open', 'closed'] as const;

/** What a stay posts on its own, which a split folio can take instead of the main one. */
export const CHARGE_ROUTES = ['room', 'restaurant', 'service', 'extra'] as const;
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
    // A split folio of a stay has a name, an optional payer and the charges routed to it.
    // The stay's main folio has none of them.
    name: text(),
    payerId: text(),
    routes: text({ enum: CHARGE_ROUTES }).array().notNull().default([]),
    currency: text().notNull(),
    status: text({ enum: FOLIO_STATUSES }).notNull().default('open'),
    closedAt: timestamp({ withTimezone: true }),
    closedBy: text(),
    // What members took off it without an approval: discounts, voids and refunds, which
    // together stay within the property's approval limit, so splitting one does not pass it.
    unapprovedReduction: money().notNull().default(0),
  },
  (t) => [
    uniqueIndex('pms_folios_org_property_number_key').on(t.orgId, t.propertyId, t.number),
    uniqueIndex('pms_folios_org_reservation_key')
      .on(t.orgId, t.reservationId)
      .where(sql`${t.name} is null`),
    index('pms_folios_org_reservation_idx').on(t.orgId, t.reservationId),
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
    /** A charge for goods took them from this outlet's stock in core (its own stock document). */
    stockOutletId: text(),
    /** That outlet's place in core when charged, which the goods left: the outlet may move. */
    stockBranchId: text(),
    stockDepartmentId: text(),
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
    // A split part's source is its original's with `:part:<id>` after it: reports find both.
    index('pms_folio_items_org_source_root_idx')
      .on(t.orgId, t.sourceType, sql`split_part(${t.sourceId}, ':part:', 1)`)
      .where(sql`${t.voidedAt} is null`),
    foreignKey({
      name: 'pms_folio_items_folio_fk',
      columns: [t.orgId, t.folioId],
      foreignColumns: [folios.orgId, folios.id],
    }),
    foreignKey({
      name: 'pms_folio_items_stock_outlet_fk',
      columns: [t.orgId, t.stockOutletId],
      foreignColumns: [outlets.orgId, outlets.id],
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
    /** When money last went back, which dates its accounting voucher. */
    refundedAt: timestamp({ withTimezone: true }),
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
    // Cash in another currency: what the guest handed over and returned, in that currency's
    // minor units, and core's rate for the day. `amount` stays in the folio currency.
    currency: text(),
    foreignAmount: money(),
    foreignRefunded: money().notNull().default(0),
    rate: numeric({ precision: 18, scale: 6, mode: 'number' }),
    // Folio-currency change handed back for foreign cash; `amount` is already net of it.
    changeGiven: money().notNull().default(0),
  },
  (t) => [
    check(
      'pms_folio_payments_foreign_check',
      sql`(${t.currency} is null and ${t.foreignAmount} is null and ${t.rate} is null and ${t.changeGiven} = 0) or (${t.currency} is not null and ${t.foreignAmount} > 0 and ${t.rate} > 0 and ${t.method} = 'cash')`,
    ),
    uniqueIndex('pms_folio_payments_org_folio_idempotency_key').on(
      t.orgId,
      t.folioId,
      t.idempotencyKey,
    ),
    uniqueIndex('pms_folio_payments_org_invoice_key')
      .on(t.orgId, t.invoiceId)
      .where(sql`${t.invoiceId} is not null`),
    index('pms_folio_payments_org_folio_idx').on(t.orgId, t.folioId),
    index('pms_folio_payments_receipt_group_idx').on(t.orgId, t.receiptGroupId),
    foreignKey({
      name: 'pms_folio_payments_folio_fk',
      columns: [t.orgId, t.folioId],
      foreignColumns: [folios.orgId, folios.id],
    }),
  ],
);
