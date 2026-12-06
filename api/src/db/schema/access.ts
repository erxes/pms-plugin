import { foreignKey, index, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { base, table } from '../table.ts';
import { properties } from './property.ts';

/**
 * The one property a member works in (`modules/access`), set by someone who sees every
 * property. Owners, admins and members with `pms.property.all` need no row; a member with none
 * works in the organisation's only active property, or in none when it has several. A deleted
 * property takes its rows with it.
 */
export const memberProperties = table(
  'member_properties',
  {
    ...base(),
    /** Core's user id. */
    userId: text().notNull(),
    propertyId: text().notNull(),
  },
  (t) => [
    uniqueIndex('pms_member_properties_org_user_key').on(t.orgId, t.userId),
    index('pms_member_properties_org_property_idx').on(t.orgId, t.propertyId),
    foreignKey({
      name: 'pms_member_properties_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }).onDelete('cascade'),
  ],
);
