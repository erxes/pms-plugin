import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { addDays } from '#/lib/dates.ts';
import { restaurant } from './restaurantSetup.ts';

/**
 * Soup for two at table 1 with 10 percent off, paid in cash; tea at the bar charged to the room
 * with no guest count; tea voided at the bar; and a sent tea taken off an open check.
 */
const aDay = async () => {
  const setup = await restaurant();
  const { client, kitchen, bar, soup, tea, table, reservation } = setup;

  const dinner = await client.check.open({ outletId: kitchen.id, tableId: table?.id, covers: 2 });
  await client.check.addLine({ checkId: dinner.id, itemId: soup.id });
  await client.check.discount({ id: dinner.id, kind: 'percent', value: 10, reason: 'Regular' });

  await client.check.pay({
    id: dinner.id,
    payments: [{ method: 'cash', amount: 9_000_00 }],
    idempotencyKey: 'dinner-cash',
  });

  const drink = await client.check.open({ outletId: bar.id });
  await client.check.addLine({ checkId: drink.id, itemId: tea.id });
  await client.check.chargeToRoom({ id: drink.id, reservationId: reservation.id });

  const wrong = await client.check.open({ outletId: bar.id });
  await client.check.addLine({ checkId: wrong.id, itemId: tea.id });
  await client.check.void({ id: wrong.id, reason: 'Wrong table' });

  const open = await client.check.open({ outletId: bar.id });
  const line = await client.check.addLine({ checkId: open.id, itemId: tea.id, quantity: 2 });
  await client.check.send({ id: open.id });
  await client.check.removeLine({ id: line.id, reason: 'Guest changed mind' });

  return { ...setup, dinner, drink, wrong };
};

describe('the restaurant report', () => {
  it('adds up closed checks over both outlets, and one outlet alone', async () => {
    const { client, propertyId, bar, drink, reservation, day } = await aDay();
    const period = { propertyId, from: day, to: day };

    const report = await client.report.restaurant(period);

    expect(report.currency).toBe('MNT');
    expect(report.totals).toMatchObject({
      sales: 11_000_00,
      tax: 0,
      discounts: 1_000_00,
      checks: 2,
      covers: 2,
      coveredSales: 9_000_00,
      voided: 1,
      voidedAmount: 2_000_00,
      toRooms: 2_000_00,
    });
    expect(report.byOutlet).toMatchObject([
      { name: 'Restaurant', sales: 9_000_00, checks: 1, covers: 2 },
      { name: 'Bar', sales: 2_000_00, checks: 1, covers: 0 },
    ]);
    expect(report.byDay).toEqual([{ day, sales: 11_000_00, checks: 2, covers: 2 }]);
    expect(report.payments).toEqual([{ method: 'cash', amount: 9_000_00, refunded: 0 }]);
    expect(report.roomCharges).toMatchObject([
      { checkId: drink.id, reservationId: reservation.id, amount: 2_000_00 },
    ]);

    const barOnly = await client.report.restaurant({ ...period, outletId: bar.id });

    expect(barOnly.totals).toMatchObject({ sales: 2_000_00, checks: 1, covers: 0, voided: 1 });
    // No check there had a table, so there is no time at one to average.
    expect(barOnly.totals.turnMinutes).toBeNull();
    expect(report.totals.turnMinutes).not.toBeNull();
    expect(barOnly.payments).toEqual([]);
  });

  it("puts a check in the hour it closed in the property's time zone", async () => {
    const { org, client, propertyId, dinner, day } = await aDay();

    await withOrg(org, async (tx) => {
      await tx.execute(
        sql`update pms_properties set timezone = 'Asia/Ulaanbaatar' where id = ${propertyId}`,
      );
      await tx.execute(
        sql`update pms_checks set closed_at = (${day}::timestamp + interval '1 hour 30 minutes') at time zone 'UTC'
          where id = ${dinner.id}`,
      );
    });

    const { byHour } = await client.report.restaurant({ propertyId, from: day, to: day });

    expect(byHour).toHaveLength(24);
    expect(byHour.find(({ hour }) => hour === 9)).toEqual({ hour: 9, sales: 9_000_00, checks: 1 });
  });

  it('refuses more than 366 nights, and an outlet of another property', async () => {
    const { client, propertyId, day } = await restaurant();
    const other = await restaurant();

    await expect(
      client.report.restaurant({ propertyId, from: day, to: addDays(day, 366) }),
    ).rejects.toMatchObject({ code: 'TOO_MANY_DAYS' });
    await expect(
      client.report.restaurant({ propertyId, from: day, to: day, outletId: other.bar.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('the restaurant items report', () => {
  it('counts what closed checks sold after their discount, by product and category', async () => {
    const { client, propertyId, day } = await aDay();

    await expect(
      client.report.restaurantItems({ propertyId, from: day, to: day }),
    ).resolves.toMatchObject({
      items: [
        { name: 'Soup', categoryName: 'Food', quantity: 1, amount: 9_000_00 },
        { name: 'Tea', categoryName: null, quantity: 1, amount: 2_000_00 },
      ],
      categories: [
        { categoryName: 'Food', quantity: 1, amount: 9_000_00 },
        { categoryName: null, quantity: 1, amount: 2_000_00 },
      ],
    });
  });
});

describe('the restaurant voids report', () => {
  it('lists the voided check, the discount and the removed line, not as sales', async () => {
    const { client, propertyId, dinner, wrong, day } = await aDay();

    await expect(
      client.report.restaurantVoids({ propertyId, from: day, to: day }),
    ).resolves.toMatchObject({
      voidedChecks: [
        { checkId: wrong.id, outletName: 'Bar', reason: 'Wrong table', amount: 2_000_00 },
      ],
      discounts: [
        { checkId: dinner.id, kind: 'percent', value: 10, amount: 1_000_00, reason: 'Regular' },
      ],
      removedLines: [
        { name: 'Tea', quantity: 2, amount: 4_000_00, sent: true, reason: 'Guest changed mind' },
      ],
    });
  });
});

describe('the restaurant tables report', () => {
  it("shows each active table's closed checks, guests and sales", async () => {
    const { client, propertyId, table, day } = await aDay();

    await expect(
      client.report.restaurantTables({ propertyId, from: day, to: day }),
    ).resolves.toMatchObject({
      tables: [{ tableId: table?.id, name: '1', seats: 4, checks: 1, covers: 2, sales: 9_000_00 }],
    });
  });
});
