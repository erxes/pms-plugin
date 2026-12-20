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
import type { DescribedTexts } from '#/lib/translations.ts';
import { base, money, table, translations } from '../table.ts';
import { properties } from './property.ts';
import { reservations } from './reservations.ts';
import { outlets } from './restaurant.ts';

export const OPEN_ORDER_STATUSES = ['requested', 'accepted', 'ready'] as const;
export const SERVICE_ORDER_STATUSES = [...OPEN_ORDER_STATUSES, 'done', 'cancelled'] as const;

/** Who placed an order: the guest from the hotel's app, or the desk for them. */
export const ORDER_CHANNELS = ['guest', 'desk'] as const;

export interface ServiceWindow {
  opensAt: string | null;
  closesAt: string | null;
}

/**
 * A property's menu of services a guest can order during a stay: each line sells one core
 * product at the property's price, in its currency. A line is turned off, never deleted.
 */
export const services = table(
  'services',
  {
    ...base(),
    propertyId: text().notNull(),
    /** New orders go to this outlet's kitchen when set. */
    kitchenOutletId: text(),
    productId: text().notNull(),
    name: text().notNull(),
    description: text().notNull().default(''),
    translations: translations<DescribedTexts>(),
    opensAt: text(),
    closesAt: text(),
    weeklyHours: jsonb().$type<(ServiceWindow | null)[]>(),
    durationMinutes: integer(),
    price: money().notNull(),
    /** The product is goods in erxes (`kind`): an order takes it from its kitchen outlet's stock. */
    goods: boolean().notNull().default(false),
    active: boolean().notNull().default(true),
    syncedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('pms_services_org_property_product_key').on(t.orgId, t.propertyId, t.productId),
    index('pms_services_org_product_idx').on(t.orgId, t.productId),
    unique('pms_services_org_id_key').on(t.orgId, t.id),
    foreignKey({
      name: 'pms_services_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }),
    foreignKey({
      name: 'pms_services_kitchen_outlet_fk',
      columns: [t.orgId, t.kitchenOutletId],
      foreignColumns: [outlets.orgId, outlets.id],
    }),
  ],
);

/**
 * A service a guest in the house asked for. The name and price are the menu's when ordered;
 * the charge reaches the folio when staff mark it done (`folioItemId`).
 */
export const serviceOrders = table(
  'service_orders',
  {
    ...base(),
    propertyId: text().notNull(),
    reservationId: text().notNull(),
    serviceId: text().notNull(),
    /** Where the order was sent, even if staff change the menu later. */
    kitchenOutletId: text(),
    name: text().notNull(),
    quantity: integer().notNull().default(1),
    unitPrice: money().notNull(),
    wantedAt: timestamp({ withTimezone: true }),
    durationMinutes: integer(),
    note: text().notNull().default(''),
    status: text({ enum: SERVICE_ORDER_STATUSES }).notNull().default('requested'),
    channel: text({ enum: ORDER_CHANNELS }).notNull().default('guest'),
    assigneeId: text(),
    acceptedAt: timestamp({ withTimezone: true }),
    readyAt: timestamp({ withTimezone: true }),
    doneAt: timestamp({ withTimezone: true }),
    cancelledAt: timestamp({ withTimezone: true }),
    cancelReason: text().notNull().default(''),
    folioItemId: text(),
    idempotencyKey: text(),
    /** The place its goods leave in core, as its kitchen outlet's was when ordered. */
    branchId: text(),
    departmentId: text(),
    createdBy: text().notNull(),
  },
  (t) => [
    index('pms_service_orders_org_property_idx').on(
      t.orgId,
      t.propertyId,
      t.status,
      t.createdAt.desc(),
    ),
    index('pms_service_orders_org_reservation_idx').on(
      t.orgId,
      t.reservationId,
      t.createdAt.desc(),
    ),
    unique('pms_service_orders_org_id_key').on(t.orgId, t.id),
    index('pms_service_orders_org_kitchen_idx')
      .on(t.orgId, t.kitchenOutletId, t.status, t.createdAt)
      .where(sql`${t.kitchenOutletId} is not null`),
    uniqueIndex('pms_service_orders_org_reservation_idempotency_key').on(
      t.orgId,
      t.reservationId,
      t.idempotencyKey,
    ),
    foreignKey({
      name: 'pms_service_orders_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }),
    foreignKey({
      name: 'pms_service_orders_reservation_fk',
      columns: [t.orgId, t.reservationId],
      foreignColumns: [reservations.orgId, reservations.id],
    }),
    foreignKey({
      name: 'pms_service_orders_service_fk',
      columns: [t.orgId, t.serviceId],
      foreignColumns: [services.orgId, services.id],
    }),
    foreignKey({
      name: 'pms_service_orders_kitchen_outlet_fk',
      columns: [t.orgId, t.kitchenOutletId],
      foreignColumns: [outlets.orgId, outlets.id],
    }),
  ],
);
