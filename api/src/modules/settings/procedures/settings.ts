import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { type Permission, PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import {
  GUEST_DETAILS,
  NO_SHOW_CHARGES,
  OCCUPANCY_BASES,
  PAYMENT_METHODS,
  propertySettings,
  settings,
} from '#/db/schema/property.ts';
import { reads, signedIn, writes } from '#/orpc.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { accessOf } from '#/modules/access/services/access.ts';
import { GuestRules, guestRulesOf } from '#/modules/notifications/rules/guestRules.ts';
import { NoticeRules, rulesOf } from '#/modules/notifications/rules/notices.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import {
  CancellationPolicy,
  changesSomething,
  Id,
  NOTHING_TO_CHANGE,
  Percent,
  TimeOfDay,
} from '#/lib/validation.ts';
import { found } from '#/lib/errors.ts';
import { isNumberFormat } from '#/modules/reservations/rules/number.ts';
import { Settings, settingsFor } from '../services/settings.ts';

const COUNTERS = {
  folio: {
    prefix: 'folioPrefix',
    counter: settings.nextFolioNumber,
    keep: (next: number) => ({
      nextFolioNumber: sql`greatest(${propertySettings.nextFolioNumber}, ${next})`,
    }),
    bump: { nextFolioNumber: sql`${settings.nextFolioNumber} + 1` },
  },
  maintenance: {
    prefix: 'maintenancePrefix',
    counter: settings.nextMaintenanceNumber,
    keep: (next: number) => ({
      nextMaintenanceNumber: sql`greatest(${propertySettings.nextMaintenanceNumber}, ${next})`,
    }),
    bump: { nextMaintenanceNumber: sql`${settings.nextMaintenanceNumber} + 1` },
  },
  check: {
    prefix: 'checkPrefix',
    counter: settings.nextCheckNumber,
    keep: (next: number) => ({
      nextCheckNumber: sql`greatest(${propertySettings.nextCheckNumber}, ${next})`,
    }),
    bump: { nextCheckNumber: sql`${settings.nextCheckNumber} + 1` },
  },
} as const;

/**
 * The next folio, work order or check number, with the property's prefix. The numbers are still
 * unique across the organisation, so they are drawn from its counter; the property's own counter
 * is kept at or past every number its documents took, ready for numbering per property.
 *
 * Lock order: the property's settings row first, then the organisation's. A booking locks its
 * property's row for its own number before its folio draws here, so taking them the other way
 * round would deadlock against it.
 */
export const nextNumber = async (
  tx: Tx,
  org: string,
  kind: keyof typeof COUNTERS,
  propertyId: string,
) => {
  const { prefix, counter, keep, bump } = COUNTERS[kind];
  const settingsOfProperty = await settingsFor(tx, propertyId, true);

  await tx.insert(settings).values({ orgId: org }).onConflictDoNothing();

  const [row] = await tx
    .update(settings)
    .set(bump)
    .returning({ number: sql<number>`${counter} - 1` });

  const { number } = found(row, 'settings');

  await tx
    .update(propertySettings)
    .set(keep(number + 1))
    .where(eq(propertySettings.propertyId, propertyId));

  return `${settingsOfProperty[prefix]}-${String(number).padStart(6, '0')}`;
};

const DocumentPrefix = z
  .string()
  .trim()
  .regex(/^[A-Z0-9]{1,10}$/, 'up to 10 capital letters or digits');

const OneEach = <const T extends readonly [string, ...string[]]>(options: T) =>
  z
    .array(z.enum(options))
    .max(options.length)
    .refine((chosen) => new Set(chosen).size === chosen.length, 'Each option once');

const DayCloseTime = TimeOfDay.refine((time) => time <= '12:00', 'Close the day by noon');
const RequiredGuestDetails = OneEach(GUEST_DETAILS);

const Shown = Settings.extend({ propertyId: z.string(), propertyName: z.string() });

const shown = async (tx: Tx, propertyId: string) => {
  const { name } = await loadProperty(tx, propertyId);
  const row = await settingsFor(tx, propertyId);

  return {
    ...Settings.parse({
      ...row,
      notifications: rulesOf(row.notifications),
      guestMessages: guestRulesOf(row.guestMessages),
    }),
    propertyId,
    propertyName: name,
  };
};

const get = reads(PERMISSIONS.view)
  .use(inProperty())
  .route({
    summary:
      "Get a property's PMS settings: number prefixes, default times, tax, payment methods, notices",
  })
  .input(z.object({ propertyId: Id }))
  .output(Shown)
  .handler(async ({ input, context: { tx } }) => shown(tx, input.propertyId));

const update = writes(PERMISSIONS.settingsManage)
  .use(inProperty())
  .route({
    summary: "Change a property's PMS settings; times as HH:MM, hold in minutes, tax as a percent",
  })
  .input(
    z
      .object({
        propertyId: Id,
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
      .refine(changesSomething('propertyId'), NOTHING_TO_CHANGE),
  )
  .output(Shown)
  .handler(async ({ input: { propertyId, ...changes }, context: { tx, member } }) => {
    const before = await shown(tx, propertyId);

    await tx
      .update(propertySettings)
      .set(changes)
      .where(eq(propertySettings.propertyId, propertyId));

    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'pms.settings.updated',
      targetType: 'settings',
      targetId: propertyId,
      targetLabel: before.propertyName,
      changes: { before, after: changes },
    });

    return shown(tx, propertyId);
  });

const usage = reads(PERMISSIONS.view)
  .use(inProperty())
  .route({
    summary: "Get the next folio, work order and check numbers a property's documents take",
  })
  .input(z.object({ propertyId: Id }))
  .output(
    z.object({
      next: z.object({ folio: z.int(), maintenance: z.int(), check: z.int() }),
    }),
  )
  .handler(async ({ context: { tx } }) => {
    const [counters] = await tx
      .select({
        folio: settings.nextFolioNumber,
        maintenance: settings.nextMaintenanceNumber,
        check: settings.nextCheckNumber,
      })
      .from(settings);

    return { next: counters ?? { folio: 1, maintenance: 1, check: 1 } };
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
