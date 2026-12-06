import { readFileSync } from 'node:fs';
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { db, withOrg } from '#/db/client.ts';
import { folios } from '#/db/schema/folios.ts';
import { properties, propertySettings, settings } from '#/db/schema/property.ts';
import { holds, reservations } from '#/db/schema/reservations.ts';
import { estate } from '#/test/estate.ts';
import { daysFromNow, guest, hotel, stayOf } from '#/test/helpers.ts';

const MIGRATION = readFileSync(
  new URL('../../../../drizzle/0044_property_settings.sql', import.meta.url),
  'utf8',
);

/** The statements that give each property its own settings row. */
const backfill = () => {
  const block = MIGRATION.split('-- backfill:start')[1]?.split('-- backfill:end')[0] ?? '';

  return block
    .split('--> statement-breakpoint')
    .map((statement) => statement.trim())
    .filter(Boolean);
};

const runBackfill = () =>
  db.transaction(async (tx) => {
    for (const statement of backfill()) await tx.execute(sql.raw(statement));
  });

const POLICY = [{ withinDays: 3, penaltyPercent: 40 }];

/**
 * An organisation as it was before the migration: workspace settings with a hold of 30 minutes,
 * Saruul House (A) holding for 20 with its own reservation prefix, B following the workspace, and
 * an archived C; no property has a settings row yet.
 */
const beforeMigration = async (format = '{year}-{number}') => {
  const place = await estate();
  const archived = await hotel(place.owner, 1);

  await place.owner.inventoryHold.create({
    propertyId: place.a.property.id,
    roomTypeId: place.a.roomType.id,
    checkIn: daysFromNow(3),
    checkOut: daysFromNow(4),
  });
  await place.owner.reservation.create({ ...stayOf(place.b, 1, 2), guests: [guest] });

  await withOrg(place.org, async (tx) => {
    await tx.delete(propertySettings);
    await tx
      .insert(settings)
      .values({
        orgId: place.org,
        holdMinutes: 30,
        taxPercent: 10,
        reservationNumberFormat: format,
        cancellationPolicy: POLICY,
        nextFolioNumber: 41,
        nextMaintenanceNumber: 7,
        nextCheckNumber: 12,
      })
      .onConflictDoUpdate({
        target: settings.orgId,
        set: {
          holdMinutes: 30,
          taxPercent: 10,
          reservationNumberFormat: format,
          cancellationPolicy: POLICY,
          nextFolioNumber: 41,
          nextMaintenanceNumber: 7,
          nextCheckNumber: 12,
        },
      });
    await tx
      .update(properties)
      .set({ holdMinutes: 20, reservationPrefix: 'SH', checkInTime: '15:00' })
      .where(eq(properties.id, place.a.property.id));
    await tx
      .update(properties)
      .set({ status: 'archived', archivedAt: new Date(), holdMinutes: 50 })
      .where(eq(properties.id, archived.property.id));
  });

  return { ...place, c: archived };
};

const rowsOf = (org: string) =>
  withOrg(org, (tx) =>
    tx
      .select({
        propertyId: propertySettings.propertyId,
        holdMinutes: propertySettings.holdMinutes,
        taxPercent: propertySettings.taxPercent,
        checkInTime: propertySettings.checkInTime,
        reservationPrefix: propertySettings.reservationPrefix,
        reservationNumberFormat: propertySettings.reservationNumberFormat,
        cancellationPolicy: propertySettings.cancellationPolicy,
        paymentMethods: propertySettings.paymentMethods,
        nextFolioNumber: propertySettings.nextFolioNumber,
        nextMaintenanceNumber: propertySettings.nextMaintenanceNumber,
        nextCheckNumber: propertySettings.nextCheckNumber,
      })
      .from(propertySettings),
  );

const rowFor = async (org: string, propertyId: string) =>
  (await rowsOf(org)).find((row) => row.propertyId === propertyId);

describe('giving each property its own settings', () => {
  it('a property without overrides gets the workspace values', async () => {
    const { org, b } = await beforeMigration();

    await runBackfill();

    expect(await rowFor(org, b.property.id)).toMatchObject({
      holdMinutes: 30,
      taxPercent: 10,
      checkInTime: '14:00',
      reservationPrefix: 'RS',
      reservationNumberFormat: '{year}-{number}',
      cancellationPolicy: POLICY,
    });
  });

  it('a format that already has the prefix is not given it twice', async () => {
    const { org, a } = await beforeMigration('{prefix}/{number}');

    await runBackfill();

    expect(await rowFor(org, a.property.id)).toMatchObject({
      reservationPrefix: 'SH',
      reservationNumberFormat: '{prefix}/{number}',
    });
  });

  it('an organisation without workspace settings gets the built-in defaults', async () => {
    const { org, b } = await beforeMigration();

    await withOrg(org, (tx) => tx.delete(settings));
    await runBackfill();

    const defaults = await withOrg(org, (tx) =>
      tx.insert(settings).values({ orgId: org }).returning(),
    );

    expect(await rowFor(org, b.property.id)).toMatchObject({
      holdMinutes: defaults[0]?.holdMinutes,
      taxPercent: defaults[0]?.taxPercent,
      reservationNumberFormat: defaults[0]?.reservationNumberFormat,
      cancellationPolicy: [],
      paymentMethods: defaults[0]?.paymentMethods,
      nextFolioNumber: 1,
    });
  });

  it('a property override wins', async () => {
    const { org, a } = await beforeMigration();

    await runBackfill();

    expect(await rowFor(org, a.property.id)).toMatchObject({
      holdMinutes: 20,
      taxPercent: 10,
      checkInTime: '15:00',
      reservationPrefix: 'SH',
      reservationNumberFormat: '{prefix}-{year}-{number}',
    });
  });

  it('an archived property gets a row', async () => {
    const { org, c } = await beforeMigration();

    await runBackfill();

    expect(await rowFor(org, c.property.id)).toMatchObject({ holdMinutes: 50 });
  });

  it('counters start at the workspace counters', async () => {
    const { org } = await beforeMigration();

    await runBackfill();

    const rows = await rowsOf(org);

    expect(rows).toHaveLength(3);

    for (const row of rows) {
      expect(row).toMatchObject({
        nextFolioNumber: 41,
        nextMaintenanceNumber: 7,
        nextCheckNumber: 12,
      });
    }
  });

  it('a second run inserts nothing', async () => {
    const { org, a } = await beforeMigration();

    await runBackfill();
    await withOrg(org, (tx) =>
      tx
        .update(propertySettings)
        .set({ holdMinutes: 45 })
        .where(eq(propertySettings.propertyId, a.property.id)),
    );
    await runBackfill();

    expect(await rowsOf(org)).toHaveLength(3);
    expect(await rowFor(org, a.property.id)).toMatchObject({ holdMinutes: 45 });
  });

  it('existing reservations, holds and folios are unchanged', async () => {
    const { org } = await beforeMigration();

    const snapshot = () =>
      withOrg(org, async (tx) => ({
        holds: await tx.select({ id: holds.id, expiresAt: holds.expiresAt }).from(holds),
        reservations: await tx
          .select({ id: reservations.id, number: reservations.number })
          .from(reservations),
        folios: await tx.select({ id: folios.id, number: folios.number }).from(folios),
      }));

    const before = await snapshot();

    await runBackfill();

    expect(before.holds).toHaveLength(1);
    expect(before.reservations).toHaveLength(1);
    expect(await snapshot()).toEqual(before);
  });
});
