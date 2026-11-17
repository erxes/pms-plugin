import {
  boolean,
  date,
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
import { properties, rooms } from './property.ts';

export const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export const TASK_TYPES = ['checkout', 'stayover', 'deep_clean', 'touch_up'] as const;

export const TASK_STATUSES = [
  'open',
  'in_progress',
  'awaiting_inspection',
  'done',
  'cancelled',
] as const;

export const ORDER_CATEGORIES = [
  'plumbing',
  'electrical',
  'hvac',
  'furniture',
  'appliance',
  'other',
] as const;

export const ORDER_STATUSES = ['open', 'in_progress', 'completed', 'closed', 'cancelled'] as const;

export interface ChecklistLine {
  label: string;
  done: boolean;
}

export const housekeepingTasks = table(
  'housekeeping_tasks',
  {
    ...base(),
    propertyId: text().notNull(),
    roomId: text().notNull(),
    stayId: text(),
    type: text({ enum: TASK_TYPES }).notNull().default('checkout'),
    priority: text({ enum: PRIORITIES }).notNull().default('normal'),
    status: text({ enum: TASK_STATUSES }).notNull().default('open'),
    assigneeId: text(),
    dueAt: timestamp({ withTimezone: true }),
    startedAt: timestamp({ withTimezone: true }),
    completedAt: timestamp({ withTimezone: true }),
    inspectedAt: timestamp({ withTimezone: true }),
    inspectedBy: text(),
    checklist: jsonb().$type<ChecklistLine[]>().notNull().default([]),
    notes: text().notNull().default(''),
    reopenedCount: integer().notNull().default(0),
    createdBy: text().notNull(),
  },
  (t) => [
    index('pms_housekeeping_tasks_org_property_idx').on(
      t.orgId,
      t.propertyId,
      t.status,
      t.createdAt,
    ),
    index('pms_housekeeping_tasks_org_room_idx').on(t.orgId, t.roomId, t.status),
    index('pms_housekeeping_tasks_org_created_idx').on(t.orgId, t.createdAt, t.id),
    unique('pms_housekeeping_tasks_org_id_key').on(t.orgId, t.id),
    foreignKey({
      name: 'pms_housekeeping_tasks_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }),
    foreignKey({
      name: 'pms_housekeeping_tasks_room_fk',
      columns: [t.orgId, t.roomId],
      foreignColumns: [rooms.orgId, rooms.id],
    }),
  ],
);

export const maintenanceOrders = table(
  'maintenance_orders',
  {
    ...base(),
    number: text().notNull(),
    propertyId: text().notNull(),
    roomId: text(),
    asset: text().notNull().default(''),
    category: text({ enum: ORDER_CATEGORIES }).notNull().default('other'),
    description: text().notNull(),
    priority: text({ enum: PRIORITIES }).notNull().default('normal'),
    status: text({ enum: ORDER_STATUSES }).notNull().default('open'),
    assigneeId: text(),
    plannedStart: date({ mode: 'string' }),
    plannedEnd: date({ mode: 'string' }),
    startedAt: timestamp({ withTimezone: true }),
    completedAt: timestamp({ withTimezone: true }),
    closedAt: timestamp({ withTimezone: true }),
    outOfOrder: boolean().notNull().default(false),
    resolution: text().notNull().default(''),
    costAmount: money(),
    costReference: text().notNull().default(''),
    housekeepingTaskId: text(),
    createdBy: text().notNull(),
  },
  (t) => [
    uniqueIndex('pms_maintenance_orders_org_number_key').on(t.orgId, t.number),
    index('pms_maintenance_orders_org_property_idx').on(
      t.orgId,
      t.propertyId,
      t.status,
      t.createdAt,
    ),
    index('pms_maintenance_orders_org_room_idx').on(t.orgId, t.roomId),
    index('pms_maintenance_orders_org_created_idx').on(t.orgId, t.createdAt, t.id),
    unique('pms_maintenance_orders_org_id_key').on(t.orgId, t.id),
    foreignKey({
      name: 'pms_maintenance_orders_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }),
    foreignKey({
      name: 'pms_maintenance_orders_room_fk',
      columns: [t.orgId, t.roomId],
      foreignColumns: [rooms.orgId, rooms.id],
    }),
  ],
);
