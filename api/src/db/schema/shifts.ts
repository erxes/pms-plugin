import { sql } from 'drizzle-orm';
import {
  boolean,
  foreignKey,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { base, money, table } from '../table.ts';
import { FOLIO_PAYMENT_METHODS } from './folios.ts';
import { properties } from './property.ts';

/**
 * A cash box at a property: the front desk's, a second desk's, the bar's. Staff open a shift on
 * it, count it at both ends, and the next holder takes over what was left in it. It is turned
 * off, never deleted, so old shifts keep its name.
 */
export const cashDrawers = table(
  'cash_drawers',
  {
    ...base(),
    propertyId: text().notNull(),
    name: text().notNull(),
    active: boolean().notNull().default(true),
    createdBy: text().notNull(),
  },
  (t) => [
    uniqueIndex('pms_cash_drawers_org_property_name_key').on(
      t.orgId,
      t.propertyId,
      sql`lower(${t.name})`,
    ),
    unique('pms_cash_drawers_org_id_key').on(t.orgId, t.id),
    foreignKey({
      name: 'pms_cash_drawers_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }),
  ],
);

/**
 * A shift of the property's schedule, in its local time: "Day" 08:00–20:00. `endsAt` before
 * `startsAt` ends the next day. A shift opened inside it takes its name and is overdue after it.
 */
export const shiftPeriods = table(
  'shift_periods',
  {
    ...base(),
    propertyId: text().notNull(),
    name: text().notNull(),
    startsAt: text().notNull(),
    endsAt: text().notNull(),
    sort: integer().notNull().default(0),
  },
  (t) => [
    index('pms_shift_periods_org_property_idx').on(t.orgId, t.propertyId, t.sort),
    foreignKey({
      name: 'pms_shift_periods_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }),
  ],
);

/**
 * A foreign currency's own count on a shift, in its minor units. It runs like the property's:
 * what the last shift left, what the holder found, and at the close what stays for the next.
 */
export interface ForeignCount {
  currency: string;
  openingExpected: number;
  openingCounted: number;
  closingExpected: number | null;
  closingCounted: number | null;
  leftInDrawer: number | null;
}

/**
 * One member's time holding a drawer, counted when it opens and when it closes. `*Expected` is
 * what the movements say the drawer holds, `*Counted` what the holder found, and a difference
 * needs a reason. A closed shift never changes.
 */
export const drawerShifts = table(
  'drawer_shifts',
  {
    ...base(),
    propertyId: text().notNull(),
    drawerId: text().notNull(),
    periodName: text(),
    periodEndsAt: timestamp({ withTimezone: true }),
    holderId: text().notNull(),
    openedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    openingExpected: money().notNull(),
    openingCounted: money().notNull(),
    openingReason: text().notNull().default(''),
    closedAt: timestamp({ withTimezone: true }),
    closedBy: text(),
    closingExpected: money(),
    closingCounted: money(),
    closingReason: text().notNull().default(''),
    leftInDrawer: money(),
    foreignCounts: jsonb().$type<ForeignCount[]>().notNull().default([]),
  },
  (t) => [
    uniqueIndex('pms_drawer_shifts_open_drawer_key')
      .on(t.orgId, t.drawerId)
      .where(sql`${t.closedAt} is null`),
    uniqueIndex('pms_drawer_shifts_open_holder_key')
      .on(t.orgId, t.holderId)
      .where(sql`${t.closedAt} is null`),
    index('pms_drawer_shifts_org_property_opened_idx').on(t.orgId, t.propertyId, t.openedAt),
    index('pms_drawer_shifts_org_drawer_opened_idx').on(t.orgId, t.drawerId, t.openedAt),
    unique('pms_drawer_shifts_org_id_key').on(t.orgId, t.id),
    foreignKey({
      name: 'pms_drawer_shifts_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }),
    foreignKey({
      name: 'pms_drawer_shifts_drawer_fk',
      columns: [t.orgId, t.drawerId],
      foreignColumns: [cashDrawers.orgId, cashDrawers.id],
    }),
  ],
);

export const MOVEMENT_KINDS = ['payment', 'refund', 'removal', 'cash_in', 'cash_out'] as const;

/**
 * Money that moved on a shift, signed: in is positive, out negative. A payment, its refund or
 * its removal names the payment; cash in and out (change float, a supplier paid from the
 * drawer) carries a note.
 */
export const drawerMovements = table(
  'drawer_movements',
  {
    ...base(),
    shiftId: text().notNull(),
    kind: text({ enum: MOVEMENT_KINDS }).notNull(),
    method: text({ enum: FOLIO_PAYMENT_METHODS }).notNull(),
    // Null: the property's currency; otherwise foreign cash, counted apart.
    currency: text(),
    amount: money().notNull(),
    paymentId: text(),
    note: text().notNull().default(''),
    createdBy: text().notNull(),
  },
  (t) => [
    index('pms_drawer_movements_org_shift_idx').on(t.orgId, t.shiftId),
    index('pms_drawer_movements_org_payment_idx')
      .on(t.orgId, t.paymentId)
      .where(sql`${t.paymentId} is not null`),
    foreignKey({
      name: 'pms_drawer_movements_shift_fk',
      columns: [t.orgId, t.shiftId],
      foreignColumns: [drawerShifts.orgId, drawerShifts.id],
    }),
  ],
);
