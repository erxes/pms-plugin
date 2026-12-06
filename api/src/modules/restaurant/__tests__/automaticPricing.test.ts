import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { payableInvoices } from '#/test/fake-payments.ts';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';
import { paidIn, servedApp, websiteCaller, websiteKey } from '#/test/website.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();

  return {
    ...sdk,
    verifyCoreEvent: (authorization: string | undefined, body: string) =>
      authorization === 'Bearer event'
        ? Promise.resolve(sdk.DeliveredEvent.parse(JSON.parse(body)))
        : Promise.reject(new Error('invalid signature')),
  };
});

const address = servedApp();
const call = websiteCaller(address);
const paidInCore = paidIn(address);

const restaurant = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const { property } = await hotel(client);
  await client.settings.update({ propertyId: property.id, taxPercent: 10, taxIncluded: false });
  const outlet = await client.outlet.create({ propertyId: property.id, name: 'Dining' });
  const dish = await client.outlet.addItem({ outletId: outlet.id, name: 'Soup', price: 1_000 });

  const rule = await client.pricingRule.create({
    propertyId: property.id,
    name: 'Three plates',
    kind: 'restaurant',
    settings: { method: 'percent', value: 20, quantity: 3 },
  });

  await client.pricingRule.update({ id: rule.id, status: 'active' });

  return { org, client, property, outlet, dish, rule };
};

describe('automatic restaurant pricing', () => {
  it('prices a full check from the original menu amounts while adding, splitting and settling', async () => {
    const { client, outlet, dish, rule } = await restaurant();
    const check = await client.check.open({ outletId: outlet.id });
    const line = await client.check.addLine({ checkId: check.id, itemId: dish.id, quantity: 2 });
    expect(line.unitPrice).toBe(1_000);

    const last = await client.check.addLine({
      checkId: check.id,
      itemId: dish.id,
      note: 'No salt',
    });

    expect(last.unitPrice).toBe(800);
    await expect(client.check.get({ id: check.id })).resolves.toMatchObject({
      subtotal: 2_400,
      due: 2_640,
    });
    await client.outlet.updateItem({ id: dish.id, price: 1_200 });
    await client.check.updateLine({ id: line.id, quantity: 3 });
    await expect(client.check.get({ id: check.id })).resolves.toMatchObject({ subtotal: 3_200 });
    const split = await client.check.split({ id: check.id, lines: [{ id: line.id, quantity: 2 }] });
    expect(split.subtotal).toBe(2_000);
    await expect(client.check.get({ id: check.id })).resolves.toMatchObject({ subtotal: 2_000 });
    await client.check.addLine({ checkId: check.id, itemId: dish.id });
    await client.check.discount({ id: check.id, kind: 'percent', value: 10 });
    await expect(client.check.get({ id: check.id })).resolves.toMatchObject({
      subtotal: 2_560,
      discount: 256,
      due: 2_534,
    });
    await client.pricingRule.update({ id: rule.id, status: 'archived' });
    await expect(client.check.get({ id: check.id })).resolves.toMatchObject({
      subtotal: 3_200,
      discount: 320,
      due: 3_168,
    });
    await expect(client.check.bill({ id: check.id, expectedDue: 2_534 })).rejects.toMatchObject({
      code: 'PRICE_CHANGED',
      data: { due: 3_168 },
    });
    await expect(client.check.get({ id: check.id })).resolves.toMatchObject({
      status: 'open',
      folioId: null,
    });
    await expect(client.check.review({ id: check.id })).resolves.toMatchObject({ subtotal: 3_200 });
    expect(
      (await client.check.list({ propertyId: outlet.propertyId, outletId: outlet.id })).items.find(
        (one) => one.id === check.id,
      )?.subtotal,
    ).toBe(3_200);
    const billed = await client.check.bill({ id: check.id, expectedDue: 3_168 });

    const partial = {
      id: billed.id,
      payments: [{ method: 'cash' as const, amount: 1_000 }],
      idempotencyKey: 'partial-bill-first',
      expectedDue: 3_168,
    };

    await client.check.pay(partial);
    await client.check.pay(partial);
    await expect(
      client.check.pay({ ...partial, idempotencyKey: 'partial-bill-next' }),
    ).rejects.toMatchObject({
      code: 'PRICE_CHANGED',
      data: { due: 2_168 },
    });
    await client.pricingRule.update({ id: rule.id, status: 'active' });
    await expect(client.check.get({ id: billed.id })).resolves.toMatchObject({
      total: 2_880,
      due: 3_168,
      balance: 2_168,
    });
  });

  it('keeps the catalog price for management and refreshes ticket lines only when their price changes', async () => {
    const { org, client, outlet, dish, rule } = await restaurant();
    await client.pricingRule.update({ id: rule.id, settings: { method: 'amount', value: 250 } });
    await expect(client.outlet.items({ outletId: outlet.id })).resolves.toMatchObject([
      { id: dish.id, price: 1_000 },
    ]);
    await expect(
      client.outlet.items({ outletId: outlet.id, selling: true }),
    ).resolves.toMatchObject([{ id: dish.id, price: 750 }]);
    const check = await client.check.open({ outletId: outlet.id });
    const first = await client.check.addLine({ checkId: check.id, itemId: dish.id });
    const reviewed = await client.check.review({ id: check.id });
    const stored = await client.check.get({ id: check.id });
    expect(reviewed.lines).toMatchObject([{ id: first.id, unitPrice: 750 }]);
    const updatedAt = stored.lines[0]?.updatedAt;
    await client.check.review({ id: check.id });
    await expect(client.check.get({ id: check.id })).resolves.toMatchObject({
      lines: [{ updatedAt }],
    });
    await client.pricingRule.update({ id: rule.id, status: 'archived' });
    const viewer = clientAs(org, ['pms.check.view']);
    await expect(viewer.check.get({ id: check.id })).resolves.toMatchObject({ total: 1_000 });
    await expect(
      viewer.check.list({ propertyId: outlet.propertyId, outletId: outlet.id }),
    ).resolves.toMatchObject({
      items: [{ total: 750 }],
    });
    const worker = clientAs(org, ['pms.check.work']);
    await expect(worker.check.review({ id: check.id })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      message: 'You need the pms.check.view permission to view this check',
    });
  });

  it('reprices each split basket before checking that its remaining discount fits', async () => {
    const { client, outlet, dish, rule } = await restaurant();
    await client.pricingRule.update({
      id: rule.id,
      settings: { method: 'percent', value: 20, minSubtotal: 3_000 },
    });
    const check = await client.check.open({ outletId: outlet.id });
    const main = await client.check.addLine({ checkId: check.id, itemId: dish.id, quantity: 5 });
    expect(main.unitPrice).toBe(800);
    await client.check.discount({ id: check.id, kind: 'amount', value: 1_500 });
    const split = await client.check.split({ id: check.id, lines: [{ id: main.id, quantity: 2 }] });
    expect(split).toMatchObject({ total: 2_000, discount: 0 });

    const { items } = await client.check.list({
      propertyId: outlet.propertyId,
      outletId: outlet.id,
    });

    expect(items.find((ticket) => ticket.id === check.id)).toMatchObject({
      subtotal: 2_400,
      discount: 1_500,
      total: 900,
    });
  });

  it('clamps a manual amount to discounted merchandise and closes the free check without payment', async () => {
    const { org, client, outlet, dish, rule } = await restaurant();
    const check = await client.check.open({ outletId: outlet.id });
    await client.check.addLine({ checkId: check.id, itemId: dish.id, quantity: 2 });
    await client.check.discount({ id: check.id, kind: 'amount', value: 1_900 });
    await client.pricingRule.update({ id: rule.id, settings: { method: 'fixed', value: 800 } });
    const viewer = clientAs(org, ['pms.check.view']);
    await expect(viewer.check.review({ id: check.id })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
    await expect(viewer.check.get({ id: check.id })).resolves.toMatchObject({
      subtotal: 1_600,
      discount: 1_600,
      due: 0,
    });
    await expect(client.check.bill({ id: check.id, expectedDue: 0 })).resolves.toMatchObject({
      total: 0,
    });
    await expect(client.check.get({ id: check.id })).resolves.toMatchObject({
      due: 0,
      tax: 0,
      paid: 0,
      balance: 0,
    });
    expect(payableInvoices(org)).toHaveLength(0);
  });

  it('posts the agreed price and tax when rules and tax change while the QR invoice awaits payment', async () => {
    const { org, client, property, outlet, dish, rule } = await restaurant();
    const [table] = await client.outlet.addTables({ outletId: outlet.id, names: ['7'] });
    const key = await websiteKey(client, property.id);

    const order = await call(`/tables/${table?.id ?? ''}/orders`, key, {
      lines: [{ dishId: dish.id, quantity: 3 }],
      idempotencyKey: 'locked-price-tax',
    });

    expect(order.body).toMatchObject({ total: 2_640, payment: { amount: 2_640 } });
    await client.pricingRule.update({ id: rule.id, status: 'archived' });
    await client.settings.update({ propertyId: outlet.propertyId, taxPercent: 5 });
    await paidInCore(org, payableInvoices(org)[0]?.id ?? '');
    const { items } = await client.check.list({ propertyId: outlet.propertyId });
    await expect(client.check.get({ id: items[0]?.id ?? '' })).resolves.toMatchObject({
      status: 'closed',
      lines: [{ unitPrice: 800 }],
      tax: 240,
      due: 2_640,
      balance: 0,
    });
    await expect(client.folio.get({ id: items[0]?.folioId ?? '' })).resolves.toMatchObject({
      status: 'closed',
    });
  });

  it('quotes the QR basket, freezes the amount for retries, and fulfils a free order once without an invoice', async () => {
    const { org, client, property, outlet, dish, rule } = await restaurant();

    const [table, otherTable] = await client.outlet.addTables({
      outletId: outlet.id,
      names: ['7', '8'],
    });

    const key = await websiteKey(client, property.id);
    const route = `/tables/${table?.id ?? ''}`;

    const lines = [
      { dishId: dish.id, quantity: 2 },
      { dishId: dish.id, quantity: 1, note: 'No salt' },
    ];

    const request = { lines, idempotencyKey: 'restaurant-basket' };
    await expect(call(`${route}/quote`, key, { lines })).resolves.toMatchObject({
      status: 200,
      body: { total: 2_640, currency: 'MNT', lines: [{ unitPrice: 800 }, { unitPrice: 800 }] },
    });
    const expired = await call(`${route}/orders`, key, { ...request, expectedTotal: 2_200 });
    expect(expired).toMatchObject({
      status: 409,
      body: { code: 'PRICE_CHANGED', data: { due: 2_640 } },
    });
    expect(payableInvoices(org)).toHaveLength(0);
    const first = await call(`${route}/orders`, key, { ...request, expectedTotal: 2_640 });
    expect(first.body).toMatchObject({ total: 2_640, payment: { amount: 2_640 } });
    await client.pricingRule.update({ id: rule.id, settings: { method: 'percent', value: 100 } });
    await expect(call(route, key)).resolves.toMatchObject({ body: { dishes: [{ price: 0 }] } });
    await expect(call(`${route}/orders`, key, request)).resolves.toMatchObject({
      body: { id: first.body.id, total: 2_640 },
    });
    await expect(
      call(`/tables/${otherTable?.id ?? ''}/orders`, key, request),
    ).resolves.toMatchObject({
      status: 409,
      body: { code: 'TAKEN', data: { field: 'idempotencyKey' } },
    });
    const another = await hotel(client);
    const anotherKey = await websiteKey(client, another.property.id);
    await expect(call(`${route}/orders`, anotherKey, request)).resolves.toMatchObject({
      status: 409,
      body: { code: 'TAKEN' },
    });
    await client.settings.update({ propertyId: outlet.propertyId, paymentMethods: ['cash'] });
    const freeRequest = { lines, idempotencyKey: 'restaurant-free' };

    await client.pricingRule.update({ id: rule.id, status: 'archived' });
    const refused = await call(`${route}/orders`, key, freeRequest);
    expect(refused).toMatchObject({ status: 409, body: { code: 'METHOD_OFF' } });
    await client.pricingRule.update({ id: rule.id, status: 'active' });

    const [free, retry] = await Promise.all([
      call(`${route}/orders`, key, freeRequest),
      call(`${route}/orders`, key, freeRequest),
    ]);

    expect(free.body).toMatchObject({ total: 0, payment: null, status: 'preparing' });
    expect(retry.body.id).toBe(free.body.id);
    expect(payableInvoices(org)).toHaveLength(1);
    const { items } = await client.check.list({ propertyId: outlet.propertyId });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ status: 'closed', total: 0 });
    await expect(client.folio.get({ id: items[0]?.folioId ?? '' })).resolves.toMatchObject({
      status: 'closed',
    });
  });
});
