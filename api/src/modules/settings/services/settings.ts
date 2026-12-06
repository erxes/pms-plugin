import { eq, getTableColumns } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import type { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { propertySettings } from '#/db/schema/property.ts';
import { found } from '#/lib/errors.ts';
import { CancellationPolicy } from '#/lib/validation.ts';
import { GuestRules } from '#/modules/notifications/rules/guestRules.ts';
import { NoticeRules } from '#/modules/notifications/rules/notices.ts';

const { orgId, id, createdAt, updatedAt, ...columns } = getTableColumns(propertySettings);

/** A property's settings as members see and change them; the counters are not settings. */
export const Settings = createSelectSchema(propertySettings, {
  cancellationPolicy: CancellationPolicy,
  notifications: NoticeRules,
  guestMessages: GuestRules,
}).omit({
  orgId: true,
  id: true,
  createdAt: true,
  updatedAt: true,
  propertyId: true,
  nextReservationNumber: true,
  nextFolioNumber: true,
  nextMaintenanceNumber: true,
  nextCheckNumber: true,
});

export type SettingsRow = z.infer<typeof Settings>;

export type PropertySettingsRow = Omit<
  typeof propertySettings.$inferSelect,
  'orgId' | 'id' | 'createdAt' | 'updatedAt'
>;

/**
 * The property's own settings, locked until the transaction ends when `lock` is set. Every
 * property has a row from the day it is made; a missing one is `NOT_FOUND`.
 */
export const settingsFor = async (
  tx: Tx,
  propertyId: string,
  lock?: boolean,
): Promise<PropertySettingsRow> => {
  const query = tx
    .select(columns)
    .from(propertySettings)
    .where(eq(propertySettings.propertyId, propertyId));

  return found((await (lock ? query.for('update') : query))[0], 'settings');
};
