import { foreignKey, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { base, money, table } from '../table.ts';
import { properties } from './property.ts';

/** What a group reservation (`pms_reservations.group_id`) asks of the whole party. */
export const groups = table(
  'groups',
  {
    ...base(),
    propertyId: text().notNull(),
    groupId: text().notNull(),
    /** Null when the group needs no deposit; payments go to the group's master folio. */
    depositRequired: money(),
    updatedBy: text().notNull(),
  },
  (t) => [
    uniqueIndex('pms_groups_org_group_key').on(t.orgId, t.propertyId, t.groupId),
    foreignKey({
      name: 'pms_groups_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }),
  ],
);
