import { sql } from 'drizzle-orm';
import {
  foreignKey,
  index,
  integer,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { base, money, table } from '../table.ts';
import { folios } from './folios.ts';
import { properties } from './property.ts';
import { reservations } from './reservations.ts';
import { outletItems, outlets, outletTables } from './restaurant.ts';

export const CHECK_STATUSES = ['open', 'closed', 'voided'] as const;

export const DISCOUNT_KINDS = ['percent', 'amount'] as const;

/** Where the food goes: eaten at the outlet, taken away, or sent to a guest's room. */
export const ORDER_TYPES = ['dine_in', 'takeaway', 'room_service'] as const;

/**
 * A table's bill at an outlet. It closes on a folio: the in-house guest's (`reservationId`) or a
 * walk-in folio of its own, which takes the payment. `tableName` is the table's name when the
 * check sat there, kept when the table is renamed or removed. A room-service check sits at no
 * table: `roomReservationId` is the in-house guest it goes to, whose room it charges unless they
 * pay. `orderType` says whether it is eaten in, taken away or sent to a room. A discount is a
 * percent of the lines or an amount off them, before tax.
 */
export const checks = table(
  'checks',
  {
    ...base(),
    number: text().notNull(),
    propertyId: text().notNull(),
    outletId: text().notNull(),
    tableId: text(),
    tableName: text().notNull().default(''),
    covers: integer(),
    roomReservationId: text(),
    orderType: text({ enum: ORDER_TYPES }).notNull().default('dine_in'),
    discountKind: text({ enum: DISCOUNT_KINDS }),
    discountValue: integer().notNull().default(0),
    approvedReduction: money().notNull().default(0),
    discountReason: text().notNull().default(''),
    /** Who gave the discount and when; empty while it has none. */
    discountedBy: text(),
    discountedAt: timestamp({ withTimezone: true }),
    status: text({ enum: CHECK_STATUSES }).notNull().default('open'),
    reservationId: text(),
    folioId: text(),
    closedAt: timestamp({ withTimezone: true }),
    closedBy: text(),
    voidReason: text().notNull().default(''),
    createdBy: text().notNull(),
  },
  (t) => [
    uniqueIndex('pms_checks_org_property_number_key').on(t.orgId, t.propertyId, t.number),
    index('pms_checks_org_property_idx').on(t.orgId, t.propertyId, t.status, t.createdAt.desc()),
    unique('pms_checks_org_id_key').on(t.orgId, t.id),
    index('pms_checks_org_property_closed_idx').on(t.orgId, t.propertyId, t.closedAt),
    foreignKey({
      name: 'pms_checks_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }),
    foreignKey({
      name: 'pms_checks_outlet_fk',
      columns: [t.orgId, t.outletId],
      foreignColumns: [outlets.orgId, outlets.id],
    }),
    index('pms_checks_org_table_idx').on(t.orgId, t.tableId),
    foreignKey({
      name: 'pms_checks_table_fk',
      columns: [t.orgId, t.tableId],
      foreignColumns: [outletTables.orgId, outletTables.id],
    }),
    foreignKey({
      name: 'pms_checks_reservation_fk',
      columns: [t.orgId, t.reservationId],
      foreignColumns: [reservations.orgId, reservations.id],
    }),
    foreignKey({
      name: 'pms_checks_room_reservation_fk',
      columns: [t.orgId, t.roomReservationId],
      foreignColumns: [reservations.orgId, reservations.id],
    }),
    foreignKey({
      name: 'pms_checks_folio_fk',
      columns: [t.orgId, t.folioId],
      foreignColumns: [folios.orgId, folios.id],
    }),
  ],
);

/**
 * Where a line is in the kitchen: `new` is not sent yet and can still change; `sent` is cooking;
 * `ready` waits at the pass; `served` went to the table, at `servedAt` when the kitchen handed it
 * over.
 */
export const LINE_STATUSES = ['new', 'sent', 'ready', 'served'] as const;

/** What a check sold: the menu's name and price when it was added. */
export const checkLines = table(
  'check_lines',
  {
    ...base(),
    checkId: text().notNull(),
    itemId: text().notNull(),
    productId: text().notNull(),
    name: text().notNull(),
    quantity: integer().notNull().default(1),
    /** The outlet price before automatic rules. Older lines use their original unit price. */
    baseUnitPrice: money(),
    unitPrice: money().notNull(),
    note: text().notNull().default(''),
    status: text({ enum: LINE_STATUSES }).notNull().default('new'),
    sentAt: timestamp({ withTimezone: true }),
    sentBy: text(),
    readyAt: timestamp({ withTimezone: true }),
    servedAt: timestamp({ withTimezone: true }),
    /** The place its goods leave in core, as its outlet's was when added: the outlet may move. */
    branchId: text(),
    departmentId: text(),
  },
  (t) => [
    index('pms_check_lines_org_check_idx').on(t.orgId, t.checkId, t.createdAt),
    index('pms_check_lines_org_kitchen_idx')
      .on(t.orgId, t.status, t.sentAt)
      .where(sql`${t.status} in ('sent', 'ready')`),
    index('pms_check_lines_org_served_idx')
      .on(t.orgId, t.servedAt)
      .where(sql`${t.servedAt} is not null`),
    foreignKey({
      name: 'pms_check_lines_check_fk',
      columns: [t.orgId, t.checkId],
      foreignColumns: [checks.orgId, checks.id],
    }),
    foreignKey({
      name: 'pms_check_lines_item_fk',
      columns: [t.orgId, t.itemId],
      foreignColumns: [outletItems.orgId, outletItems.id],
    }),
  ],
);

/**
 * A line taken off a check, kept so the restaurant's voids report shows what was removed, by whom
 * and why. A line the kitchen had not been sent is removed with no reason.
 */
export const checkLineRemovals = table(
  'check_line_removals',
  {
    ...base(),
    propertyId: text().notNull(),
    checkId: text().notNull(),
    productId: text().notNull(),
    name: text().notNull(),
    quantity: integer().notNull(),
    unitPrice: money().notNull(),
    sentAt: timestamp({ withTimezone: true }),
    removedBy: text().notNull(),
    removedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    reason: text().notNull().default(''),
  },
  (t) => [
    index('pms_check_line_removals_org_property_idx').on(t.orgId, t.propertyId, t.removedAt),
    foreignKey({
      name: 'pms_check_line_removals_check_fk',
      columns: [t.orgId, t.checkId],
      foreignColumns: [checks.orgId, checks.id],
    }),
  ],
);
