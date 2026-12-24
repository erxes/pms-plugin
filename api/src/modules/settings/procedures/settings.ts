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
} from '#/db/schema/property.ts';
import { reads, signedIn, writes } from '#/orpc.ts';
import { inProperty, outletsOf } from '#/modules/access/scope.ts';
import { accessOf } from '#/modules/access/services/access.ts';
import { readLink } from '#/modules/mto/services/link.ts';
import { GuestRules, guestRulesOf } from '#/modules/notifications/rules/guestRules.ts';
import { NoticeRules, rulesOf } from '#/modules/notifications/rules/notices.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { till } from './till.ts';
import { refuseOpenShifts } from '#/modules/shifts/services/shifts.ts';
import {
  CancellationPolicy,
  changesSomething,
  Currency,
  Id,
  Money,
  NOTHING_TO_CHANGE,
  Percent,
  TimeOfDay,
} from '#/lib/validation.ts';
import { fail, found } from '#/lib/errors.ts';
import { isNumberFormat } from '#/modules/reservations/rules/number.ts';
import { Settings, settingsFor } from '../services/settings.ts';

const COUNTERS = {
  folio: {
    prefix: propertySettings.folioPrefix,
    counter: propertySettings.nextFolioNumber,
    bump: { nextFolioNumber: sql`${propertySettings.nextFolioNumber} + 1` },
  },
  maintenance: {
    prefix: propertySettings.maintenancePrefix,
    counter: propertySettings.nextMaintenanceNumber,
    bump: { nextMaintenanceNumber: sql`${propertySettings.nextMaintenanceNumber} + 1` },
  },
  check: {
    prefix: propertySettings.checkPrefix,
    counter: propertySettings.nextCheckNumber,
    bump: { nextCheckNumber: sql`${propertySettings.nextCheckNumber} + 1` },
  },
} as const;

/**
 * The next folio, work order or check number of a property, with its prefix. Each property
 * counts on its own: the update locks its settings row until the transaction ends, the only lock
 * a number takes, so two documents never share a number and a rolled-back one frees its number.
 */
export const nextNumber = async (tx: Tx, propertyId: string, kind: keyof typeof COUNTERS) => {
  const { prefix, counter, bump } = COUNTERS[kind];

  const [row] = await tx
    .update(propertySettings)
    .set(bump)
    .where(eq(propertySettings.propertyId, propertyId))
    .returning({ prefix, number: sql<number>`${counter} - 1` });

  const { prefix: shown, number } = found(row, 'settings');

  return `${shown}-${String(number).padStart(6, '0')}`;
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

const Shown = Settings.extend({
  propertyId: z.string(),
  propertyName: z.string(),
  propertyCurrency: z.string(),
});

const shown = async (tx: Tx, propertyId: string) => {
  const { name, currency } = await loadProperty(tx, propertyId);
  const row = await settingsFor(tx, propertyId);

  return {
    ...Settings.parse({
      ...row,
      notifications: rulesOf(row.notifications),
      guestMessages: guestRulesOf(row.guestMessages),
    }),
    propertyId,
    propertyName: name,
    propertyCurrency: currency,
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
        cashShifts: z.boolean().optional(),
        approvalLimit: Money.optional(),
        cashCurrencies: z
          .array(Currency)
          .max(10)
          .transform((codes) => [...new Set(codes)])
          .optional(),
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

    if (changes.cashShifts === false) await refuseOpenShifts(tx, propertyId);

    if (changes.cashCurrencies) {
      const { currency } = await loadProperty(tx, propertyId);

      if (changes.cashCurrencies.includes(currency)) {
        throw fail('SAME_CURRENCY', `${currency} is the property's own currency`);
      }
    }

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
  .handler(async ({ input, context: { tx } }) => {
    const [counters] = await tx
      .select({
        folio: propertySettings.nextFolioNumber,
        maintenance: propertySettings.nextMaintenanceNumber,
        check: propertySettings.nextCheckNumber,
      })
      .from(propertySettings)
      .where(eq(propertySettings.propertyId, input.propertyId));

    return { next: found(counters, 'settings') };
  });

const me = signedIn
  .route({
    summary:
      "Get the signed-in member's organisation and user ids, PMS permissions, the properties and outlets they work in (null: every outlet), whether they are read-only and whether PMS is connected to MTO",
  })
  .output(
    z.object({
      orgId: z.string(),
      userId: z.string(),
      permissions: z.array(z.string()),
      readOnly: z.boolean(),
      properties: z.object({ all: z.boolean(), propertyId: z.string().nullable() }),
      outletIds: z.array(z.string()).nullable(),
      mtoConnected: z.boolean(),
    }),
  )
  .handler(async ({ context: { member } }) => {
    const { access, link, outletIds } = await withOrg(member.orgId, async (tx) => ({
      access: await accessOf(tx, member),
      link: await readLink(tx),
      outletIds: await outletsOf(tx, member),
    }));

    return {
      orgId: member.orgId,
      userId: member.userId,
      permissions: Object.values(PERMISSIONS).filter((action: Permission) => member.can(action)),
      readOnly: !member.canChange(),
      properties: access.all
        ? { all: true, propertyId: null }
        : { all: false, propertyId: access.propertyId },
      outletIds,
      mtoConnected: link !== null,
    };
  });

export const settingsProcedures = { get, till, update, usage, me };
