import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { addDays } from '#/lib/dates.ts';
import { restaurant } from './restaurantSetup.ts';

const sumOf = (rows: { amount: number }[]) => rows.reduce((sum, row) => sum + row.amount, 0);

describe('the restaurant report after folio changes', () => {
  it('drops a charge voided after the check closed from sales, tax and payments alike', async () => {
    const { client, propertyId, kitchen, soup, day } = await restaurant();
    await client.settings.update({ propertyId, taxPercent: 10, taxIncluded: false });
    const tea = await client.outlet.addItem({ outletId: kitchen.id, name: 'Tea', price: 2_000_00 });

    const dinner = await client.check.open({ outletId: kitchen.id });
    await client.check.addLine({ checkId: dinner.id, itemId: soup.id });
    await client.check.addLine({ checkId: dinner.id, itemId: tea.id });
    await client.check.pay({
      id: dinner.id,
      payments: [{ method: 'cash', amount: 13_200_00 }],
      idempotencyKey: 'dinner-cash',
    });

    const { folioId } = await client.check.get({ id: dinner.id });
    const folio = await client.folio.get({ id: folioId ?? '' });
    const teaCharge = folio.items.find((item) => item.description === 'Tea');
    const [payment] = folio.payments;

    await client.folio.setClosed({ id: folio.id, closed: false });
    await client.folio.voidItem({ itemId: teaCharge?.id ?? '', reason: 'Not served' });
    await client.payment.refundRecorded({
      paymentId: payment?.id ?? '',
      amount: 2_200_00,
      reason: 'Tea not served',
    });

    const report = await client.report.restaurant({ propertyId, from: day, to: day });

    expect(report.totals).toMatchObject({ sales: 10_000_00, tax: 1_000_00, toRooms: 0 });
    expect(report.payments).toEqual([{ method: 'cash', amount: 11_000_00, refunded: 2_200_00 }]);
    expect(report.totals.sales + report.totals.tax).toBe(
      sumOf(report.payments) + report.totals.toRooms,
    );
    await expect(
      client.report.restaurantItems({ propertyId, from: day, to: day }),
    ).resolves.toMatchObject({ items: [{ name: 'Soup', quantity: 1, amount: 10_000_00 }] });
  });

  it("counts what a walk-in folio took for the part of a check's charge moved onto it", async () => {
    const { org, client, propertyId, kitchen, bar, soup, tea, day } = await restaurant();

    const dinner = await client.check.open({ outletId: kitchen.id });
    await client.check.addLine({ checkId: dinner.id, itemId: soup.id });
    const drink = await client.check.open({ outletId: bar.id });
    await client.check.addLine({ checkId: drink.id, itemId: tea.id });

    const own = await client.check.bill({ id: dinner.id });
    const other = await client.check.bill({ id: drink.id });
    const folio = await client.folio.get({ id: own.folioId ?? '' });

    await client.folio.transfer({
      itemId: folio.items[0]?.id ?? '',
      toFolioId: other.folioId ?? '',
      amount: 4_000_00,
      expectedAmount: folio.items[0]?.amount,
    });
    await client.payment.record({ folioId: own.folioId ?? '', method: 'cash', amount: 6_000_00 });
    await client.payment.record({ folioId: other.folioId ?? '', method: 'card', amount: 6_000_00 });

    // The tea's check closed the day before, so only the soup's part of that folio is this day's.
    await withOrg(org, (tx) =>
      tx.execute(sql`update pms_checks set closed_at = closed_at - interval '1 day'
        where id = ${drink.id}`),
    );

    const report = await client.report.restaurant({ propertyId, from: day, to: day });

    expect(report.totals.sales).toBe(10_000_00);
    expect(report.payments).toEqual([
      { method: 'cash', amount: 6_000_00, refunded: 0 },
      { method: 'card', amount: 4_000_00, refunded: 0 },
    ]);
  });
});

describe('the restaurant items report', () => {
  it('sells a free item on a check that comes to nothing, on the overview too', async () => {
    const { client, propertyId, bar, day } = await restaurant();
    const water = await client.outlet.addItem({ outletId: bar.id, name: 'Water', price: 0 });
    const check = await client.check.open({ outletId: bar.id });
    await client.check.addLine({ checkId: check.id, itemId: water.id });
    await client.check.bill({ id: check.id });

    await expect(
      client.report.restaurantItems({ propertyId, from: day, to: day }),
    ).resolves.toMatchObject({ items: [{ name: 'Water', quantity: 1, amount: 0 }] });
    await expect(client.check.summary({ propertyId, day })).resolves.toMatchObject({
      sales: 0,
      topItems: [{ name: 'Water', quantity: 1, amount: 0 }],
    });
  });

  it('adds up to the sales when a discount splits into fractions', async () => {
    const { client, propertyId, bar, day } = await restaurant();
    const check = await client.check.open({ outletId: bar.id });

    for (const name of ['Juice', 'Soda', 'Milk']) {
      const item = await client.outlet.addItem({ outletId: bar.id, name, price: 1_00 });
      await client.check.addLine({ checkId: check.id, itemId: item.id });
    }

    await client.check.discount({ id: check.id, kind: 'amount', value: 1_00, reason: 'Regular' });
    await client.check.bill({ id: check.id });

    const { totals } = await client.report.restaurant({ propertyId, from: day, to: day });
    const { items } = await client.report.restaurantItems({ propertyId, from: day, to: day });

    expect(totals.sales).toBe(2_00);
    expect(items).toHaveLength(3);
    expect(sumOf(items)).toBe(totals.sales);
  });
});

describe('the restaurant tables report', () => {
  it('keeps a table switched off since, with what it sold', async () => {
    const { org, client, propertyId, kitchen, soup, table, day } = await restaurant();
    const dinner = await client.check.open({ outletId: kitchen.id, tableId: table?.id, covers: 2 });
    await client.check.addLine({ checkId: dinner.id, itemId: soup.id });
    await client.check.bill({ id: dinner.id });

    await withOrg(org, (tx) =>
      tx.execute(sql`update pms_outlet_tables set active = false where id = ${table?.id ?? ''}`),
    );

    await expect(
      client.report.restaurantTables({ propertyId, from: day, to: day }),
    ).resolves.toMatchObject({ tables: [{ tableId: table?.id, checks: 1, sales: 10_000_00 }] });
    await expect(
      client.report.restaurantTables({ propertyId, from: addDays(day, 1), to: addDays(day, 1) }),
    ).resolves.toMatchObject({ tables: [] });
  });
});
