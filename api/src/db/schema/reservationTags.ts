import { sql } from 'drizzle-orm';
import { foreignKey, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { base, table } from '../table.ts';
import { reservations } from './reservations.ts';

// `color` is a `#rrggbb` swatch; a tag without one shows in the muted colour.
export const tags = table('tags', { ...base(), name: text().notNull(), color: text() }, (t) => [
  unique('pms_tags_org_id_key').on(t.orgId, t.id),
  uniqueIndex('pms_tags_org_name_key').on(t.orgId, sql`lower(${t.name})`),
]);

export const reservationTags = table(
  'reservation_tags',
  { ...base(), reservationId: text().notNull(), tagId: text().notNull() },
  (t) => [
    unique('pms_reservation_tags_org_link_key').on(t.orgId, t.reservationId, t.tagId),
    foreignKey({
      name: 'pms_reservation_tags_reservation_fk',
      columns: [t.orgId, t.reservationId],
      foreignColumns: [reservations.orgId, reservations.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'pms_reservation_tags_tag_fk',
      columns: [t.orgId, t.tagId],
      foreignColumns: [tags.orgId, tags.id],
    }).onDelete('cascade'),
  ],
);
