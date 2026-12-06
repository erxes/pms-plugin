import { readFileSync } from 'node:fs';
import { DrizzleQueryError, eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { db, withOrg } from '#/db/client.ts';
import { checks } from '#/db/schema/checks.ts';
import { folios } from '#/db/schema/folios.ts';
import { propertySettings, settings } from '#/db/schema/property.ts';
import { reservationNumberSequences, reservations } from '#/db/schema/reservations.ts';
import { todayIn } from '#/lib/dates.ts';
import { type Estate, estate } from '#/test/estate.ts';
import { type Client, guest, stayOf } from '#/test/helpers.ts';
import { numberAround } from '../rules/number.ts';

type Place = Estate['a'];

const MIGRATION = readFileSync(
  new URL('../../../../drizzle/0045_property_numbers.sql', import.meta.url),
  'utf8',
);

/** The statements that move every counter to its property. */
const runBackfill = () =>
  db.transaction(async (tx) => {
    const block = MIGRATION.split('-- backfill:start')[1]?.split('-- backfill:end')[0] ?? '';

    const statements = block
      .split('--> statement-breakpoint')
      .map((statement) => statement.trim())
      .filter(Boolean);

    for (const statement of statements) await tx.execute(sql.raw(statement));
  });

const today = todayIn('UTC').replaceAll('-', '');

const book = (client: Client, place: Place) =>
  client.reservation.create({ ...stayOf(place, 3, 5), adults: 1, guests: [guest] });

const openCheck = async (client: Client, place: Place) => {
  const outlet = await client.outlet.create({ propertyId: place.property.id, name: 'Grill' });

  return client.check.open({ outletId: outlet.id });
};

const repair = (client: Client, place: Place) =>
  client.maintenance.create({ propertyId: place.property.id, description: 'Boiler' });

const uniqueViolation = (error: unknown) =>
  error instanceof DrizzleQueryError &&
  typeof error.cause === 'object' &&
  error.cause !== null &&
  'code' in error.cause &&
  error.cause.code === '23505';

describe('numbers per property', () => {
  it('A and B count independently', async () => {
    const { owner, a, b } = await estate();

    const first = await book(owner, a);
    const second = await book(owner, a);
    const before = await owner.settings.usage({ propertyId: b.property.id });
    const other = await book(owner, b);

    expect([first.number, second.number]).toEqual([`RS-${today}-0001`, `RS-${today}-0002`]);
    expect(before).toEqual({ next: { folio: 1, maintenance: 1, check: 1 } });
    expect(other.number).toBe(`RS-${today}-0001`);
    await expect(owner.settings.usage({ propertyId: a.property.id })).resolves.toEqual({
      next: { folio: 3, maintenance: 1, check: 1 },
    });
    await expect(owner.settings.usage({ propertyId: b.property.id })).resolves.toEqual({
      next: { folio: 2, maintenance: 1, check: 1 },
    });
  });

  it('the first number after migration does not repeat an existing one', async () => {
    const { org, owner, a, b } = await estate();
    const booked = await book(owner, a);
    const check = await openCheck(owner, b);

    const scope = JSON.stringify(
      numberAround('{prefix}-{year}{month}{day}-{number}', {
        prefix: '{prefix}',
        property: '{property}',
        day: todayIn('UTC'),
      }),
    );

    // Before the migration the organisation had one sequence and one counter per document.
    await withOrg(org, async (tx) => {
      await tx.execute(
        sql`ALTER TABLE pms_reservation_number_sequences ALTER COLUMN property_id DROP NOT NULL`,
      );
      await tx.delete(reservationNumberSequences);
      await tx.execute(
        sql`INSERT INTO pms_reservation_number_sequences (id, org_id, scope, counter)
            VALUES (gen_random_uuid()::text, ${org}, ${scope}, 41)`,
      );
      await tx
        .update(reservations)
        .set({ number: `RS-${today}-0041` })
        .where(eq(reservations.id, booked.id));
      await tx
        .update(folios)
        .set({ number: 'FO-000057' })
        .where(eq(folios.reservationId, booked.id));
      await tx.update(checks).set({ number: 'CH-000030' }).where(eq(checks.id, check.id));
      await tx.update(propertySettings).set({ nextFolioNumber: 2, nextCheckNumber: 2 });
    });

    await runBackfill();

    const nextA = await book(owner, a);
    const nextB = await book(owner, b);

    expect(nextA.number).toBe(`RS-${today}-0042`);
    expect(nextB.number).toBe(`RS-${today}-0042`);
    await expect(owner.reservation.get({ id: nextA.id })).resolves.toMatchObject({
      folio: { number: 'FO-000058' },
    });
    await expect(owner.settings.usage({ propertyId: b.property.id })).resolves.toMatchObject({
      next: { check: 31 },
    });
    await expect(
      withOrg(org, (tx) =>
        tx
          .select()
          .from(reservationNumberSequences)
          .where(sql`property_id IS NULL`),
      ),
    ).resolves.toEqual([]);
  });

  it('the same number may exist in both properties', async () => {
    const { org, owner, a, b } = await estate();
    const inA = await book(owner, a);
    const inB = await book(owner, b);
    const againInA = await book(owner, a);

    expect(inB.number).toBe(inA.number);

    const duplicate = withOrg(org, (tx) =>
      tx.update(reservations).set({ number: inA.number }).where(eq(reservations.id, againInA.id)),
    ).catch((error: unknown) => error);

    expect(uniqueViolation(await duplicate)).toBe(true);
  });

  it('folio, check and maintenance numbers are per property', async () => {
    const { org, owner, a, b } = await estate();

    const numbersIn = async (place: Place) => {
      const reservation = await owner.reservation.get({ id: (await book(owner, place)).id });

      return {
        folio: reservation.folio?.number,
        check: (await openCheck(owner, place)).number,
        maintenance: (await repair(owner, place)).number,
      };
    };

    const expected = { folio: 'FO-000001', check: 'CH-000001', maintenance: 'MO-000001' };

    await expect(numbersIn(a)).resolves.toEqual(expected);
    await expect(numbersIn(b)).resolves.toEqual(expected);
    // No number is drawn from, or recreates, the organisation's retired settings row.
    await expect(withOrg(org, (tx) => tx.select().from(settings))).resolves.toEqual([]);
  });
});
