import { foreignKey, primaryKey, text, timestamp, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { base, table } from '../table.ts';
import { properties } from './property.ts';
import { outlets } from './restaurant.ts';

/**
 * A PMS role: the actions it grants (`pms.*`, never `pms.property.all`: where a member works is
 * their staff row's property). Presets carry their `presetKey`, are seeded from
 * `manifest/roles.ts` and are copied, not edited; the rest are the hotel's own.
 */
export const roles = table(
  'roles',
  {
    ...base(),
    presetKey: text(),
    name: text().notNull(),
    description: text().notNull().default(''),
    permissions: text().array().notNull().default([]),
  },
  (t) => [
    unique('pms_roles_org_id_key').on(t.orgId, t.id),
    uniqueIndex('pms_roles_org_preset_key').on(t.orgId, t.presetKey),
  ],
);

/**
 * A member's PMS role (`modules/access`): in one property, or in every property when
 * `propertyId` is null. Owners and admins need no row. A row copied from the old
 * per-member property has no role until the member's first signed-in request builds it
 * (`services/legacy.ts`).
 */
export const staff = table(
  'staff',
  {
    ...base(),
    /** Core's user id. */
    userId: text().notNull(),
    roleId: text(),
    propertyId: text(),
  },
  (t) => [
    unique('pms_staff_org_user_property_key')
      .on(t.orgId, t.userId, t.propertyId)
      .nullsNotDistinct(),
    foreignKey({
      name: 'pms_staff_role_fk',
      columns: [t.orgId, t.roleId],
      foreignColumns: [roles.orgId, roles.id],
    }),
    foreignKey({
      name: 'pms_staff_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }).onDelete('cascade'),
  ],
);

/** The outlets a member's POS work is limited to; a member with none works in every outlet. */
export const staffOutlets = table(
  'staff_outlets',
  {
    orgId: text().notNull(),
    userId: text().notNull(),
    outletId: text().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.userId, t.outletId], name: 'pms_staff_outlets_pkey' }),
    foreignKey({
      name: 'pms_staff_outlets_outlet_fk',
      columns: [t.orgId, t.outletId],
      foreignColumns: [outlets.orgId, outlets.id],
    }).onDelete('cascade'),
  ],
);

/**
 * When an organisation's roles moved from core into PMS. A member core made before then gets
 * a role built once from their token's `pms.*` permissions (`services/legacy.ts`).
 */
export const roleCutovers = table('role_cutovers', {
  orgId: text().primaryKey(),
  at: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/** The members whose old rights were imported, so the token's `pms.*` is never read again. */
export const roleImports = table(
  'role_imports',
  {
    orgId: text().notNull(),
    userId: text().notNull(),
    at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.userId], name: 'pms_role_imports_pkey' })],
);
