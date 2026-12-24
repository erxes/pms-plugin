import { describe, expect, it } from 'vite-plus/test';
import { auditOf, clientAs, hotel, newOrg } from '#/test/helpers.ts';

const WAITER = [
  'pms.property.view',
  'pms.check.view',
  'pms.check.work',
  'pms.check.pay',
  'pms.payment.manage',
];

const COOK = ['pms.property.view', 'pms.check.view', 'pms.kitchen.work'];

/** A restaurant at 10% tax on top, selling soup at 10 000 and tea at 2 000, with table 1. */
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

  const check = await client.check.open({
    outletId: outlet.id,
    tableId: table?.id ?? '',
    covers: 2,
  });

  return { org, client, place, outlet, soup, tea, check };
};

describe('the kitchen', () => {
  it('cooks what was sent, a ticket per send, and keeps what came off', async () => {
    const { org, outlet, soup, tea, check } = await restaurant();
    const waiter = clientAs(org, WAITER);
    const cook = clientAs(org, COOK);

    await waiter.check.addLine({ checkId: check.id, itemId: soup.id, quantity: 2 });
    await waiter.check.addLine({ checkId: check.id, itemId: tea.id, note: 'No sugar' });

    await expect(waiter.check.get({ id: check.id })).resolves.toMatchObject({ unsent: 2 });

    const { sent } = await waiter.check.send({ id: check.id });

    expect(sent.map(({ name, status }) => ({ name, status }))).toEqual([
      { name: 'Soup', status: 'sent' },
      { name: 'Tea', status: 'sent' },
    ]);
    await expect(waiter.check.send({ id: check.id })).rejects.toMatchObject({
      code: 'NOTHING_TO_SEND',
    });

    // Another soup after the send is a new line on a new ticket.
    await waiter.check.addLine({ checkId: check.id, itemId: soup.id });
    await waiter.check.send({ id: check.id });

    const tickets = await cook.kitchen.tickets({ outletId: outlet.id });

    expect(tickets).toMatchObject([
      {
        number: check.number,
        tableName: '1',
        covers: 2,
        lines: [
          { name: 'Soup', quantity: 2 },
          { name: 'Tea', note: 'No sugar' },
        ],
      },
      { lines: [{ name: 'Soup', quantity: 1 }] },
    ]);

    const [first] = tickets;
    const firstIds = first?.lines.map((line) => line.id) ?? [];

    await expect(
      waiter.check.updateLine({ id: firstIds[0] ?? '', quantity: 3 }),
    ).rejects.toMatchObject({ code: 'WRONG_STATUS', data: { status: 'sent' } });
    await expect(
      waiter.kitchen.mark({ outletId: outlet.id, lineIds: firstIds, status: 'ready' }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED', data: { permission: 'pms.kitchen.work' } });

    await cook.kitchen.mark({ outletId: outlet.id, lineIds: firstIds, status: 'ready' });

    await expect(waiter.check.get({ id: check.id })).resolves.toMatchObject({ ready: 2 });

    const served = await cook.kitchen.mark({
      outletId: outlet.id,
      lineIds: firstIds,
      status: 'served',
    });

    expect(served.ids.toSorted()).toEqual(firstIds.toSorted());
    await expect(
      cook.kitchen.mark({ outletId: outlet.id, lineIds: firstIds, status: 'sent' }),
    ).rejects.toMatchObject({
      code: 'WRONG_STATUS',
      data: { status: 'served' },
    });
    await expect(cook.kitchen.tickets({ outletId: outlet.id })).resolves.toHaveLength(1);

    const [cooked] = firstIds;

    await expect(waiter.check.removeLine({ id: cooked ?? '' })).rejects.toMatchObject({
      code: 'REASON_REQUIRED',
    });
    await waiter.check.removeLine({ id: cooked ?? '', reason: 'Spilled' });
    await expect(auditOf(org)).resolves.toContainEqual(
      expect.objectContaining({ action: 'pms.check.line_removed', target_id: check.id }),
    );
  });
});

describe('paying at the table', () => {
  it('takes a discount off before tax and bills what the check said it was due', async () => {
    const { org, client, soup, tea, check } = await restaurant();

    await client.check.addLine({ checkId: check.id, itemId: soup.id, quantity: 2 });
    await client.check.addLine({ checkId: check.id, itemId: tea.id });
    await client.check.discount({ id: check.id, kind: 'percent', value: 10, reason: 'Regular' });

    const quoted = await client.check.get({ id: check.id });

    // 22 000 less 10% is 19 800, and 10% tax on top is 21 780.
    expect(quoted).toMatchObject({
      subtotal: 22_000_00,
      discount: 2_200_00,
      total: 19_800_00,
      tax: 1_980_00,
      due: 21_780_00,
      paid: null,
    });
    await expect(
      clientAs(org, WAITER).check.discount({ id: check.id, kind: null }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED', data: { permission: 'pms.check.discount' } });
    await expect(
      client.check.discount({ id: check.id, kind: 'percent', value: 120 }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    const pay = {
      id: check.id,
      payments: [
        { method: 'cash' as const, amount: 10_000_00 },
        { method: 'card' as const, amount: 11_780_00, reference: '4421' },
      ],
      idempotencyKey: 'pay-table-1',
    };

    await expect(
      client.check.pay({ ...pay, payments: [{ method: 'cash', amount: 30_000_00 }] }),
    ).rejects.toMatchObject({ code: 'NOTHING_DUE', data: { due: 21_780_00 } });

    const paid = await clientAs(org, WAITER).check.pay(pay);

    expect(paid.status).toBe('closed');
    await expect(client.check.pay(pay)).resolves.toMatchObject({ id: check.id });
    await expect(client.check.get({ id: check.id })).resolves.toMatchObject({
      paid: 21_780_00,
      balance: 0,
    });

    const folio = await client.folio.get({ id: paid.folioId ?? '' });

    expect(folio).toMatchObject({ status: 'closed', totals: { balance: 0 } });
    expect(folio.payments).toHaveLength(2);
  });

  it('takes the rest of a billed check on its folio, without billing it again', async () => {
    const { org, client, soup, check } = await restaurant();
    const cashier = clientAs(org, ['pms.property.view', 'pms.check.view', 'pms.check.pay']);

    await client.check.addLine({ checkId: check.id, itemId: soup.id });
    await expect(
      cashier.check.pay({
        id: check.id,
        payments: [{ method: 'cash', amount: 11_000_00 }],
        idempotencyKey: 'pay-open',
      }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED', data: { permission: 'pms.check.work' } });

    // Part in cash, the rest left for a QR code the guest never paid.
    await client.check.pay({
      id: check.id,
      payments: [{ method: 'cash', amount: 4_000_00 }],
      idempotencyKey: 'pay-part',
    });
    await expect(client.check.get({ id: check.id })).resolves.toMatchObject({
      due: 11_000_00,
      balance: 7_000_00,
    });

    await cashier.check.pay({
      id: check.id,
      payments: [{ method: 'card', amount: 7_000_00 }],
      idempotencyKey: 'pay-rest',
    });
    await expect(client.check.get({ id: check.id })).resolves.toMatchObject({
      paid: 11_000_00,
      balance: 0,
    });
  });

  it('splits part of a line onto a check of its own at the same table', async () => {
    const { client, soup, tea, check } = await restaurant();
    const soups = await client.check.addLine({ checkId: check.id, itemId: soup.id, quantity: 3 });
    const teaLine = await client.check.addLine({ checkId: check.id, itemId: tea.id });

    const split = await client.check.split({
      id: check.id,
      lines: [
        { id: soups.id, quantity: 1 },
        { id: teaLine.id, quantity: 1 },
      ],
    });

    expect(split).toMatchObject({ tableName: '1', subtotal: 12_000_00, status: 'open' });
    await expect(client.check.get({ id: check.id })).resolves.toMatchObject({
      subtotal: 20_000_00,
      lines: [{ name: 'Soup', quantity: 2 }],
    });
    await expect(
      client.check.split({ id: check.id, lines: [{ id: soups.id, quantity: 5 }] }),
    ).rejects.toMatchObject({ code: 'QUANTITY_TOO_BIG', data: { max: 2 } });
  });
});

describe('the restaurants’ day', () => {
  it('adds up what closed checks sold today, by item, outlet and hour', async () => {
    const { client, place, outlet, soup, tea, check } = await restaurant();

    await client.check.addLine({ checkId: check.id, itemId: soup.id, quantity: 2 });
    await client.check.addLine({ checkId: check.id, itemId: tea.id, quantity: 3 });
    await client.check.bill({ id: check.id });

    const paid = await client.check.open({ outletId: outlet.id });

    await client.check.addLine({ checkId: paid.id, itemId: tea.id });
    await client.check.pay({
      id: paid.id,
      payments: [{ method: 'cash', amount: 2_200_00 }],
      idempotencyKey: 'pay-summary',
    });

    const open = await client.check.open({ outletId: outlet.id });

    await client.check.addLine({ checkId: open.id, itemId: tea.id });

    const day = await client.check.summary({ propertyId: place.property.id });

    expect(day).toMatchObject({
      currency: 'MNT',
      sales: 28_000_00,
      checks: 2,
      covers: 2,
      openChecks: 1,
      openTotal: 2_000_00,
      topItems: [
        { name: 'Tea', quantity: 4, amount: 8_000_00 },
        { name: 'Soup', quantity: 2, amount: 20_000_00 },
      ],
      byOutlet: [{ name: 'Restaurant', sales: 28_000_00, checks: 2 }],
      byMethod: [{ method: 'cash', amount: 2_200_00 }],
    });
    expect(day.byHour).toHaveLength(24);
    expect(day.byHour.reduce((sum, hour) => sum + hour.sales, 0)).toBe(28_000_00);
    await expect(
      clientAs(newOrg()).check.summary({ propertyId: place.property.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
