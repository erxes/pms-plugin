import { eq, getTableColumns, isNull, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { type Permission, PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import {
  GUEST_DETAILS,
  NO_SHOW_CHARGES,
  OCCUPANCY_BASES,
  PAYMENT_METHODS,
  properties,
  settings,
} from '#/db/schema/property.ts';
import { reads, signedIn, writes } from '#/orpc.ts';
import { accessOf } from '#/modules/access/services/access.ts';
import { GuestRules, guestRulesOf } from '#/modules/notifications/rules/guestRules.ts';
import { NoticeRules, rulesOf } from '#/modules/notifications/rules/notices.ts';
import {
  CancellationPolicy,
  changesSomething,
  NOTHING_TO_CHANGE,
  Percent,
  TimeOfDay,
} from '#/lib/validation.ts';
import { found } from '#/lib/errors.ts';
import { isNumberFormat } from '#/modules/reservations/rules/number.ts';

const {
  orgId,
  id,
  createdAt,
  updatedAt,
  nextReservationNumber: _reservations,
  nextFolioNumber: _folios,
  nextMaintenanceNumber: _orders,
  nextCheckNumber: _checks,
  propertyMode: _retiredMode,
  paymentGatewayIds: _retiredGateways,
  ...columns
} = getTableColumns(settings);

export const Settings = createSelectSchema(settings, {
  cancellationPolicy: CancellationPolicy,
  notifications: NoticeRules,
  guestMessages: GuestRules,
}).omit({
  orgId: true,
  id: true,
  createdAt: true,
  updatedAt: true,
  nextReservationNumber: true,
  nextFolioNumber: true,
  nextMaintenanceNumber: true,
  nextCheckNumber: true,
  propertyMode: true,
  paymentGatewayIds: true,
});

export type SettingsRow = z.infer<typeof Settings>;

export const settingsOf = async (tx: Tx, org: string) => {
  const [kept] = await tx.select(columns).from(settings);

  if (kept) return kept;

  await tx.insert(settings).values({ orgId: org }).onConflictDoNothing();

  return found((await tx.select(columns).from(settings))[0], 'settings');
};

const COUNTERS = {
  folio: {
    prefix: settings.folioPrefix,
    ownPrefix: properties.folioPrefix,
    counter: settings.nextFolioNumber,
    bump: { nextFolioNumber: sql`${settings.nextFolioNumber} + 1` },
  },
  maintenance: {
    prefix: settings.maintenancePrefix,
    ownPrefix: properties.maintenancePrefix,
    counter: settings.nextMaintenanceNumber,
    bump: { nextMaintenanceNumber: sql`${settings.nextMaintenanceNumber} + 1` },
  },
  check: {
    prefix: settings.checkPrefix,
    ownPrefix: properties.checkPrefix,
    counter: settings.nextCheckNumber,
    bump: { nextCheckNumber: sql`${settings.nextCheckNumber} + 1` },
  },
};

export const nextNumber = async (
  tx: Tx,
  org: string,
  kind: keyof typeof COUNTERS,
  propertyId: string,
) => {
  await settingsOf(tx, org);

  const { prefix, ownPrefix, counter, bump } = COUNTERS[kind];

  const [row] = await tx
    .update(settings)
    .set(bump)
    .returning({ prefix, number: sql<number>`${counter} - 1` });

  const taken = found(row, 'settings');

  const [property] = await tx
    .select({ prefix: ownPrefix })
    .from(properties)
    .where(eq(properties.id, propertyId));

  return `${property?.prefix ?? taken.prefix}-${String(taken.number).padStart(6, '0')}`;
};

export const DocumentPrefix = z
  .string()
  .trim()
  .regex(/^[A-Z0-9]{1,10}$/, 'up to 10 capital letters or digits');

const OneEach = <const T extends readonly [string, ...string[]]>(options: T) =>
  z
    .array(z.enum(options))
    .max(options.length)
    .refine((chosen) => new Set(chosen).size === chosen.length, 'Each option once');

export const DayCloseTime = TimeOfDay.refine((time) => time <= '12:00', 'Close the day by noon');
export const RequiredGuestDetails = OneEach(GUEST_DETAILS);

const shown = <T extends { notifications: unknown; guestMessages: unknown }>(row: T) => ({
  ...row,
  notifications: rulesOf(row.notifications),
  guestMessages: guestRulesOf(row.guestMessages),
});

const get = reads(PERMISSIONS.view)
  .route({
    summary:
      "Get the organisation's PMS settings: number prefixes, default times, tax, payment methods, notices",
  })
  .output(Settings)
  .handler(async ({ context: { tx, member } }) => shown(await settingsOf(tx, member.orgId)));

const update = writes(PERMISSIONS.settingsManage)
  .route({
    summary:
      "Change the organisation's PMS settings; times as HH:MM, hold in minutes, tax as a percent",
  })
  .input(
    z
      .object({
        reservationPrefix: DocumentPrefix.optional(),
        reservationNumberFormat: z
          .string()
          .trim()
          .refine(
            isNumberFormat,
            'Use only {prefix} {property} {year} {yy} {month} {day} and exactly one {number}',
          )
          .optional(),
        reservationNumberDigits: z.int().min(1).max(8).optional(),
        folioPrefix: DocumentPrefix.optional(),
        maintenancePrefix: DocumentPrefix.optional(),
        checkPrefix: DocumentPrefix.optional(),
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
        dayClosesAt: DayCloseTime.optional(),
        autoNoShow: z.boolean().optional(),
        cancellationPolicy: CancellationPolicy.optional(),
        paymentMethods: OneEach(PAYMENT_METHODS)
          .min(1, 'Keep at least one payment method on')
          .optional(),
        requiredGuestDetails: RequiredGuestDetails.optional(),
        notifications: NoticeRules.optional(),
        guestMessages: GuestRules.optional(),
      })
      .refine(changesSomething(), NOTHING_TO_CHANGE),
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

    return shown(found(saved, 'settings'));
  });

const OVERRIDABLE = [
  'holdMinutes',
  'checkInTime',
  'checkOutTime',
  'taxPercent',
  'taxIncluded',
  'requireInspection',
] as const;

const usage = reads(PERMISSIONS.view)
  .route({
    summary:
      'Get the next folio, work order and check numbers, and which properties override each default',
  })
  .output(
    z.object({
      next: z.object({
        folio: z.int(),
        maintenance: z.int(),
        check: z.int(),
      }),
      overrides: z.record(
        z.enum(OVERRIDABLE),
        z.array(z.object({ id: z.string(), name: z.string() })),
      ),
    }),
  )
  .handler(async ({ context: { tx, member } }) => {
    await settingsOf(tx, member.orgId);

    const [counters] = await tx
      .select({
        folio: settings.nextFolioNumber,
        maintenance: settings.nextMaintenanceNumber,
        check: settings.nextCheckNumber,
      })
      .from(settings);

    const places = await tx
      .select({
        id: properties.id,
        name: properties.name,
        holdMinutes: properties.holdMinutes,
        checkInTime: properties.checkInTime,
        checkOutTime: properties.checkOutTime,
        taxPercent: properties.taxPercent,
        taxIncluded: properties.taxIncluded,
        requireInspection: properties.requireInspection,
      })
      .from(properties)
      .where(isNull(properties.archivedAt))
      .orderBy(properties.name);

    const setting = (field: (typeof OVERRIDABLE)[number]) =>
      places
        .filter((place) => place[field] !== null)
        .map((place) => ({ id: place.id, name: place.name }));

    return {
      next: found(counters, 'settings'),
      overrides: {
        holdMinutes: setting('holdMinutes'),
        checkInTime: setting('checkInTime'),
        checkOutTime: setting('checkOutTime'),
        taxPercent: setting('taxPercent'),
        taxIncluded: setting('taxIncluded'),
        requireInspection: setting('requireInspection'),
      },
    };
  });

const me = signedIn
  .route({
    summary:
      "Get the signed-in member's user id, PMS permissions, the properties they work in and whether they are read-only",
  })
  .output(
    z.object({
      userId: z.string(),
      permissions: z.array(z.string()),
      readOnly: z.boolean(),
      properties: z.object({ all: z.boolean(), propertyId: z.string().nullable() }),
    }),
  )
  .handler(async ({ context: { member } }) => {
    const access = await withOrg(member.orgId, (tx) => accessOf(tx, member));

    return {
      userId: member.userId,
      permissions: Object.values(PERMISSIONS).filter((action: Permission) => member.can(action)),
      readOnly: !member.canChange(),
      properties: access.all
        ? { all: true, propertyId: null }
        : { all: false, propertyId: access.propertyId },
    };
  });

export const settingsProcedures = { get, update, usage, me };
