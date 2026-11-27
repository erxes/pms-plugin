import { foreignKey, index, jsonb, text } from 'drizzle-orm/pg-core';
import type { PricingSettings } from '#/modules/pricing/settings.ts';
import { base, table } from '../table.ts';
import { properties } from './property.ts';

export const PRICING_KINDS = ['room', 'restaurant', 'service'] as const;
export const PRICING_STATUSES = ['draft', 'active', 'archived'] as const;

export const pricingRules = table(
  'pricing_rules',
  {
    ...base(),
    propertyId: text().notNull(),
    name: text().notNull(),
    kind: text({ enum: PRICING_KINDS }).notNull(),
    status: text({ enum: PRICING_STATUSES }).notNull().default('draft'),
    currency: text().notNull(),
    settings: jsonb().$type<PricingSettings>().notNull(),
  },
  (t) => [
    index('pms_pricing_rules_org_property_kind_status_idx').on(
      t.orgId,
      t.propertyId,
      t.kind,
      t.status,
    ),
    foreignKey({
      name: 'pms_pricing_rules_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }).onDelete('cascade'),
  ],
);
