import { sql } from 'drizzle-orm';
import {
  boolean,
  foreignKey,
  index,
  integer,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { base, money, table } from '../table.ts';
import { folioPayments } from './folios.ts';
import { properties } from './property.ts';

/** The holder works until submission. The drawer passes to the next holder at acceptance. */
export const drawerShifts = table(
  'drawer_shifts',
  {
    ...base(),
    propertyId: text().notNull(),
    holderId: text().notNull(),
    requestId: text(),
    previousShiftId: text(),
    openedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    openingCash: money().notNull(),
    balance: money().notNull(),
    revision: integer().notNull().default(0),
    submittedAt: timestamp({ withTimezone: true }),
    submittedBy: text(),
    submitRevision: integer(),
    expectedCash: money(),
    countedCash: money(),
    note: text().notNull().default(''),
    varianceReason: text().notNull().default(''),
    overrideReason: text().notNull().default(''),
    acceptedAt: timestamp({ withTimezone: true }),
    acceptedBy: text(),
    acceptRevision: integer(),
    acceptedCash: money(),
    acceptedExpected: money(),
    acceptReason: text().notNull().default(''),
  },
  (t) => [
    unique('pms_drawer_shifts_org_property_id_key').on(t.orgId, t.propertyId, t.id),
    uniqueIndex('pms_drawer_shifts_org_current_key')
      .on(t.orgId, t.propertyId)
      .where(sql`${t.acceptedAt} is null`),
    uniqueIndex('pms_drawer_shifts_org_first_request_key').on(t.orgId, t.propertyId, t.requestId),
    uniqueIndex('pms_drawer_shifts_org_previous_key').on(t.orgId, t.propertyId, t.previousShiftId),
    index('pms_drawer_shifts_org_property_opened_idx').on(t.orgId, t.propertyId, t.openedAt),
    foreignKey({
      name: 'pms_drawer_shifts_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }),
    foreignKey({
      name: 'pms_drawer_shifts_previous_fk',
      columns: [t.orgId, t.propertyId, t.previousShiftId],
      foreignColumns: [t.orgId, t.propertyId, t.id],
    }),
  ],
);

/** Each amount is signed. Corrections stay with the original receipt and its counting period. */
export const drawerMovements = table(
  'drawer_movements',
  {
    ...base(),
    propertyId: text().notNull(),
    shiftId: text().notNull(),
    phase: text({ enum: ['shift', 'handover'] }).notNull(),
    kind: text({ enum: ['receipt', 'refund', 'add', 'remove', 'correction'] }).notNull(),
    amount: money().notNull(),
    actorId: text().notNull(),
    reason: text().notNull().default(''),
    paymentId: text(),
    requestId: text(),
    afterCount: boolean().notNull().default(false),
  },
  (t) => [
    index('pms_drawer_movements_org_shift_idx').on(t.orgId, t.shiftId, t.createdAt),
    uniqueIndex('pms_drawer_movements_org_manual_key')
      .on(t.orgId, t.propertyId, t.requestId)
      .where(sql`${t.kind} in ('add', 'remove')`),
    uniqueIndex('pms_drawer_movements_org_payment_kind_key')
      .on(t.orgId, t.paymentId, t.kind)
      .where(sql`${t.kind} in ('receipt', 'correction')`),
    foreignKey({
      name: 'pms_drawer_movements_shift_fk',
      columns: [t.orgId, t.propertyId, t.shiftId],
      foreignColumns: [drawerShifts.orgId, drawerShifts.propertyId, drawerShifts.id],
    }),
    foreignKey({
      name: 'pms_drawer_movements_payment_fk',
      columns: [t.orgId, t.paymentId],
      foreignColumns: [folioPayments.orgId, folioPayments.id],
    }),
  ],
);
