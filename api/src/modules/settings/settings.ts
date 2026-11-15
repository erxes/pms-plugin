import { getTableColumns, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { type Permission, PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { NO_SHOW_CHARGES, OCCUPANCY_BASES, settings } from '#/db/schema/property.ts';
import { reads, signedIn, writes } from '#/orpc.ts';
import { CancellationPolicy, found, Percent, TimeOfDay } from '../shared.ts';

const {
  orgId,
  id,
  createdAt,
  updatedAt,
  nextReservationNumber: _reservations,
  nextFolioNumber: _folios,
  nextMaintenanceNumber: _orders,
  ...columns
} = getTableColumns(settings);

const Settings = createSelectSchema(settings, { cancellationPolicy: CancellationPolicy }).omit({
  orgId: true,
  id: true,
  createdAt: true,
  updatedAt: true,
  nextReservationNumber: true,
  nextFolioNumber: true,
  nextMaintenanceNumber: true,
});

export type SettingsRow = z.infer<typeof Settings>;

export const settingsOf = async (tx: Tx, org: string) => {
  await tx.insert(settings).values({ orgId: org }).onConflictDoNothing();

  return found((await tx.select(columns).from(settings))[0], 'No settings');
};

const COUNTERS = {
  reservation: {
    prefix: settings.reservationPrefix,
    counter: settings.nextReservationNumber,
    bump: { nextReservationNumber: sql`${settings.nextReservationNumber} + 1` },
  },
  folio: {
    prefix: settings.folioPrefix,
    counter: settings.nextFolioNumber,
    bump: { nextFolioNumber: sql`${settings.nextFolioNumber} + 1` },
  },
  maintenance: {
    prefix: settings.maintenancePrefix,
    counter: settings.nextMaintenanceNumber,
    bump: { nextMaintenanceNumber: sql`${settings.nextMaintenanceNumber} + 1` },
  },
};

export const nextNumber = async (tx: Tx, org: string, kind: keyof typeof COUNTERS) => {
  await settingsOf(tx, org);

  const { prefix, counter, bump } = COUNTERS[kind];

  const [row] = await tx
    .update(settings)
    .set(bump)
    .returning({ prefix, number: sql<number>`${counter} - 1` });

  const taken = found(row, 'No settings');

  return `${taken.prefix}-${String(taken.number).padStart(6, '0')}`;
};

const Prefix = z
  .string()
  .trim()
  .regex(/^[A-Z0-9]{1,10}$/, 'up to 10 capital letters or digits');

const get = reads(PERMISSIONS.view)
  .output(Settings)
  .handler(async ({ context: { tx, member } }) => settingsOf(tx, member.orgId));

const update = writes(PERMISSIONS.settingsManage)
  .input(
    z.object({
      reservationPrefix: Prefix.optional(),
      folioPrefix: Prefix.optional(),
      maintenancePrefix: Prefix.optional(),
      holdMinutes: z
        .int()
        .min(1)
        .max(60 * 24 * 14)
        .optional(),
      checkInTime: TimeOfDay.optional(),
      checkOutTime: TimeOfDay.optional(),
      taxPercent: Percent.optional(),
      taxIncluded: z.boolean().optional(),
      requireInspection: z.boolean().optional(),
      settleAtCheckOut: z.boolean().optional(),
      noShowCharge: z.enum(NO_SHOW_CHARGES).optional(),
      occupancyBase: z.enum(OCCUPANCY_BASES).optional(),
      cancellationPolicy: CancellationPolicy.optional(),
    }),
  )
  .output(Settings)
  .handler(async ({ input, context: { tx, member } }) => {
    const before = await settingsOf(tx, member.orgId);
    const [saved] = await tx.update(settings).set(input).returning(columns);

    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'pms.settings.updated',
      targetType: 'settings',
      targetId: 'pms',
      changes: { before, after: input },
    });

    return found(saved, 'No settings');
  });

const me = signedIn
  .output(z.object({ userId: z.string(), permissions: z.array(z.string()), readOnly: z.boolean() }))
  .handler(({ context: { member } }) => ({
    userId: member.userId,
    permissions: Object.values(PERMISSIONS).filter((action: Permission) => member.can(action)),
    readOnly: !member.canChange(),
  }));

export const settingsProcedures = { get, update, me };
