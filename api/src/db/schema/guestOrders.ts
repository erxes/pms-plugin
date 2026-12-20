import {
  foreignKey,
  index,
  jsonb,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { base, money, table } from '../table.ts';
import { folios } from './folios.ts';
import { properties } from './property.ts';
import { outlets, outletTables } from './restaurant.ts';
import { checks } from './checks.ts';

/** An order waits for its payment, then goes to the kitchen. One not paid by `expiresAt` lapses. */
export const GUEST_ORDER_STATUSES = ['pending', 'paid'] as const;

/** A dish as the guest ordered it, at the menu's price then. */
export interface GuestOrderLine {
  itemId: string;
  productId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  note: string;
  /** The charge agreed before payment. Older orders stored only their unit price. */
  charge?: { taxAmount: number; amount: number };
}

/**
 * What a guest orders from a table's QR code on the property's website. It is paid on a walk-in
 * folio of its own, by core's invoice; once paid it becomes a check at the table, its dishes sent
 * to the kitchen and its charges on that folio (`checkId`). Staff never see one unpaid.
 */
export const guestOrders = table(
  'guest_orders',
  {
    ...base(),
    propertyId: text().notNull(),
    outletId: text().notNull(),
    tableId: text().notNull(),
    folioId: text().notNull(),
    status: text({ enum: GUEST_ORDER_STATUSES }).notNull().default('pending'),
    lines: jsonb().$type<GuestOrderLine[]>().notNull(),
    total: money().notNull(),
    note: text().notNull().default(''),
    /** The guest's app sends one per order, so an order sent twice is one order. */
    idempotencyKey: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    paidAt: timestamp({ withTimezone: true }),
    checkId: text(),
    /** The place its goods are held at in core, as its outlet's was when ordered. */
    branchId: text(),
    departmentId: text(),
  },
  (t) => [
    uniqueIndex('pms_guest_orders_org_key_key').on(t.orgId, t.idempotencyKey),
    index('pms_guest_orders_org_folio_idx').on(t.orgId, t.folioId),
    unique('pms_guest_orders_org_id_key').on(t.orgId, t.id),
    foreignKey({
      name: 'pms_guest_orders_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }),
    foreignKey({
      name: 'pms_guest_orders_outlet_fk',
      columns: [t.orgId, t.outletId],
      foreignColumns: [outlets.orgId, outlets.id],
    }),
    foreignKey({
      name: 'pms_guest_orders_table_fk',
      columns: [t.orgId, t.tableId],
      foreignColumns: [outletTables.orgId, outletTables.id],
    }),
    foreignKey({
      name: 'pms_guest_orders_folio_fk',
      columns: [t.orgId, t.folioId],
      foreignColumns: [folios.orgId, folios.id],
    }),
    foreignKey({
      name: 'pms_guest_orders_check_fk',
      columns: [t.orgId, t.checkId],
      foreignColumns: [checks.orgId, checks.id],
    }),
  ],
);
