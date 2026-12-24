import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { clientAs, daysFromNow, hotel, newOrg } from '#/test/helpers.ts';

/** A restaurant at 10% tax on top, with table 1, soup at 10 000 and tea at 2 000. */
const restaurant = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client);

  await client.settings.update({
    propertyId: place.property.id,
    taxPercent: 10,
    taxIncluded: false,
  });

  const outlet = await client.outlet.create({ propertyId: place.property.id, name: 'Restaurant' });
  const [table] = await client.outlet.addTables({ outletId: outlet.id, names: ['1'] });
  const soup = await client.outlet.addItem({ outletId: outlet.id, name: 'Soup', price: 10_000_00 });
  const tea = await client.outlet.addItem({ outletId: outlet.id, name: 'Tea', price: 2_000_00 });
  const tableId = table?.id ?? '';

  const withLines = async (itemIds: string[]) => {
    const check = await client.check.open({ outletId: outlet.id, tableId });

    for (const itemId of itemIds) await client.check.addLine({ checkId: check.id, itemId });

    return check;
  };

  return { org, client, place, outlet, tableId, hallId: table?.hallId ?? '', soup, tea, withLines };
};

describe('what a check comes to', () => {
  it('rounds the tax once on what is left after the discount, so a full comp is 0', async () => {
    const { client, outlet, withLines } = await restaurant();
    // At 10% each line's tax of 1.5 rounds up to 2 on its own.
    const bun = await client.outlet.addItem({ outletId: outlet.id, name: 'Bun', price: 15 });
    const jam = await client.outlet.addItem({ outletId: outlet.id, name: 'Jam', price: 15 });
    const comped = await withLines([bun.id, jam.id]);

    await client.check.discount({ id: comped.id, kind: 'percent', value: 100, reason: 'Comp' });
    await expect(client.check.get({ id: comped.id })).resolves.toMatchObject({
      subtotal: 30,
      discount: 30,
      total: 0,
      tax: 0,
      due: 0,
    });

    const billed = await client.check.bill({ id: comped.id });
    const folio = await client.folio.get({ id: billed.folioId ?? '' });

    expect(folio).toMatchObject({ status: 'closed', totals: { charges: 0, balance: 0 } });
    expect(
      folio.items
        .map(({ description, taxAmount, amount }) => ({ description, taxAmount, amount }))
        .toSorted((a, b) => a.description.localeCompare(b.description)),
    ).toEqual([
      { description: 'Bun', taxAmount: 2, amount: 17 },
      { description: 'Discount: Comp', taxAmount: -4, amount: -34 },
      { description: 'Jam', taxAmount: 2, amount: 17 },
    ]);

    // 15 off leaves 15, whose tax is 2.
    const part = await withLines([bun.id, jam.id]);

    await client.check.discount({ id: part.id, kind: 'amount', value: 15 });
    await expect(client.check.get({ id: part.id })).resolves.toMatchObject({
      total: 15,
      tax: 2,
      due: 17,
    });
  });
});

describe('changing lines while the kitchen gets them', () => {
  it('never changes a line a send took meanwhile', async () => {
    const { client, soup, withLines } = await restaurant();

    for (let round = 0; round < 10; round += 1) {
      const check = await withLines([soup.id]);
      const [line] = (await client.check.get({ id: check.id })).lines;

      // The change lands before the send and goes to the kitchen, or after it and is refused.
      const [, updated] = await Promise.all([
        client.check.send({ id: check.id }),
        client.check.updateLine({ id: line?.id ?? '', quantity: 3 }).then(
          ({ status }) => ({ status }),
          (error: unknown) => error,
        ),
      ]);

      expect([
        { status: 'new' },
        expect.objectContaining({ code: 'WRONG_STATUS', data: { status: 'sent' } }),
      ]).toContainEqual(updated);
    }
  });
});

const at = (hour: number) => new Date(Date.UTC(2030, 0, 15, hour));

describe('seating a booked party', () => {
  it('seats them on the check already open at their table', async () => {
    const { client, place, tableId, hallId, withLines, tea } = await restaurant();

    const booking = await client.tableBooking.create({
      hallId,
      tableIds: [tableId],
      startsAt: at(12),
      endsAt: at(14),
      guestName: 'Bat',
      guestPhone: '99112233',
      partySize: 2,
    });

    const waiting = await withLines([tea.id]);
    const seated = await client.tableBooking.setStatus({ id: booking.id, status: 'seated' });

    expect(seated.checkId).toBe(waiting.id);
    await expect(
      client.check.list({ propertyId: place.property.id, statuses: ['open'] }),
    ).resolves.toMatchObject({
      items: [{ id: waiting.id }],
    });
  });
});

describe('splitting a discounted check', () => {
  it('takes a percent off along, and keeps an amount off whole where it was', async () => {
    const { client, soup, tea, withLines } = await restaurant();
    const shared = await withLines([soup.id, tea.id]);
    const [soupLine, teaLine] = (await client.check.get({ id: shared.id })).lines;

    await client.check.discount({ id: shared.id, kind: 'percent', value: 10, reason: 'Regular' });

    await expect(
      client.check.split({ id: shared.id, lines: [{ id: soupLine?.id ?? '', quantity: 1 }] }),
    ).resolves.toMatchObject({
      subtotal: 10_000_00,
      discount: 1_000_00,
      discountKind: 'percent',
      discountValue: 10,
      discountReason: 'Regular',
    });
    // Whatever share stays, a percent off can always go along with the rest.
    await expect(
      client.check.split({ id: shared.id, lines: [{ id: teaLine?.id ?? '', quantity: 1 }] }),
    ).resolves.toMatchObject({ subtotal: 2_000_00, discountKind: 'percent', discountValue: 10 });

    const fixed = await withLines([soup.id, tea.id]);
    const [fixedSoup, fixedTea] = (await client.check.get({ id: fixed.id })).lines;

    await client.check.discount({
      id: fixed.id,
      kind: 'amount',
      value: 10_000_00,
      reason: 'Birthday',
    });

    await expect(
      client.check.split({ id: fixed.id, lines: [{ id: fixedSoup?.id ?? '', quantity: 1 }] }),
    ).rejects.toMatchObject({
      code: 'DISCOUNT_TOO_BIG',
      message: `The discount on check ${fixed.number} is more than what stays on it: change it first`,
    });

    await expect(
      client.check.split({ id: fixed.id, lines: [{ id: fixedTea?.id ?? '', quantity: 1 }] }),
    ).resolves.toMatchObject({
      subtotal: 2_000_00,
      discount: 0,
      discountKind: null,
      discountReason: '',
    });
    await expect(client.check.get({ id: fixed.id })).resolves.toMatchObject({
      subtotal: 10_000_00,
      discount: 10_000_00,
      discountReason: 'Birthday',
    });
    expect(teaLine?.name).toBe('Tea');
  });
});

describe('paying twice at once', () => {
  it('pays the check once when the same press arrives twice together', async () => {
    const { client, tea, withLines } = await restaurant();
    const check = await withLines([tea.id]);

    const pay = {
      id: check.id,
      payments: [{ method: 'cash' as const, amount: 2_200_00 }],
      idempotencyKey: 'double-press',
    };

    const [first, second] = await Promise.all([client.check.pay(pay), client.check.pay(pay)]);

    expect([first.status, second.status]).toEqual(['closed', 'closed']);
    expect(first.folioId).toBe(second.folioId);

    const folio = await client.folio.get({ id: first.folioId ?? '' });

    expect(folio.payments).toHaveLength(1);
    expect(folio).toMatchObject({ status: 'closed', totals: { paid: 2_200_00, balance: 0 } });

    // A walk-in bill has no stay to wait on: the desk reopens and closes it again as it likes.
    await expect(client.folio.setClosed({ id: folio.id, closed: false })).resolves.toMatchObject({
      status: 'open',
    });
    await expect(client.folio.setClosed({ id: folio.id, closed: true })).resolves.toMatchObject({
      status: 'closed',
    });
  });
});

describe('the day’s takings', () => {
  it('counts a payment on the day its check closed, and what sold after the discount', async () => {
    const { org, client, place, soup, tea, withLines } = await restaurant();
    const halved = await withLines([soup.id, tea.id]);

    await client.check.discount({ id: halved.id, kind: 'percent', value: 50 });
    await client.check.pay({
      id: halved.id,
      payments: [{ method: 'cash', amount: 6_600_00 }],
      idempotencyKey: 'pay-halved',
    });

    const today = await client.check.summary({ propertyId: place.property.id });

    expect(today).toMatchObject({
      sales: 6_000_00,
      discounts: 6_000_00,
      topItems: [
        { name: 'Soup', quantity: 1, amount: 5_000_00 },
        { name: 'Tea', quantity: 1, amount: 1_000_00 },
      ],
      byMethod: [{ method: 'cash', amount: 6_600_00 }],
    });

    await withOrg(org, (tx) =>
      tx.execute(sql`update pms_folio_payments set created_at = created_at - interval '1 day'`),
    );

    // A payment counts on the day its check closed, like the sales, so the day's payments add up
    // to what it sold.
    await expect(client.check.summary({ propertyId: place.property.id })).resolves.toMatchObject({
      sales: 6_000_00,
      byMethod: [{ method: 'cash', amount: 6_600_00 }],
    });
    await expect(
      client.check.summary({ propertyId: place.property.id, day: daysFromNow(-1) }),
    ).resolves.toMatchObject({ sales: 0, byMethod: [] });
  });

  it('spends per guest only on the checks that counted guests, and keeps stale checks apart', async () => {
    const { org, client, place, outlet, tableId, soup, tea } = await restaurant();

    const paid = async (covers: number | null, itemId: string, key: string) => {
      const check = await client.check.open({ outletId: outlet.id, tableId, covers });

      await client.check.addLine({ checkId: check.id, itemId });

      const total = itemId === soup.id ? 11_000_00 : 2_200_00;

      await client.check.pay({
        id: check.id,
        payments: [{ method: 'cash', amount: total }],
        idempotencyKey: key,
      });

      return check;
    };

    await paid(2, soup.id, 'two-guests');
    await paid(null, tea.id, 'no-guests');

    const forgotten = await client.check.open({ outletId: outlet.id, tableId, covers: 1 });

    await client.check.addLine({ checkId: forgotten.id, itemId: tea.id });
    await client.check.open({ outletId: outlet.id, tableId, covers: 1 });

    await withOrg(org, (tx) =>
      tx.execute(
        sql`update pms_checks set created_at = now() - interval '13 hours' where id = ${forgotten.id}`,
      ),
    );

    await expect(client.check.summary({ propertyId: place.property.id })).resolves.toMatchObject({
      sales: 12_000_00,
      covers: 2,
      coveredSales: 10_000_00,
      openChecks: 2,
      staleOpen: { count: 1, amount: 2_000_00 },
      lastWeek: { sales: 0, checks: 0, covers: 0, coveredSales: 0 },
    });
  });

  it('sets the day beside the same weekday a week before', async () => {
    const { org, client, place, withLines, tea } = await restaurant();
    const check = await withLines([tea.id]);

    await client.check.pay({
      id: check.id,
      payments: [{ method: 'cash', amount: 2_200_00 }],
      idempotencyKey: 'last-week',
    });
    await withOrg(org, (tx) =>
      tx.execute(sql`update pms_checks set closed_at = closed_at - interval '7 days'`),
    );

    const today = await client.check.summary({ propertyId: place.property.id });

    expect(today).toMatchObject({
      sales: 0,
      lastWeek: { sales: 2_000_00, checks: 1, covers: 0, coveredSales: 0 },
    });
    expect(today.lastWeek.byHour).toHaveLength(24);
    expect(today.lastWeek.byHour.reduce((sum, hour) => sum + hour.sales, 0)).toBe(2_000_00);
  });

  it('leaves out of the week before what closed later in the day than now', async () => {
    const { org, client, place, withLines, tea } = await restaurant();
    const check = await withLines([tea.id]);
    const { id: propertyId, timezone } = place.property;

    await client.check.pay({
      id: check.id,
      payments: [{ method: 'cash', amount: 2_200_00 }],
      idempotencyKey: 'last-week-late',
    });
    await withOrg(org, (tx) =>
      tx.execute(sql`update pms_checks set closed_at =
        (date_trunc('day', now() at time zone ${timezone}) - interval '6 days 1 second')
          at time zone ${timezone}`),
    );

    const today = await client.check.summary({ propertyId });

    expect(today.lastWeek).toMatchObject({ sales: 0, checks: 0 });
    expect(today.lastWeek.byHour[23]).toMatchObject({ sales: 2_000_00 });
  });
});
