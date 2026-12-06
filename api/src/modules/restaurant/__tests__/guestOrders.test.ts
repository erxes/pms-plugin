import type * as Sdk from '@erxes/plugin-sdk';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { fakeCore } from '#/test/fake-core.ts';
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

const Order = z.object({ id: z.string(), status: z.string(), total: z.int() });

afterEach(() => {
  vi.useRealTimers();
});

/** A hotel's restaurant with one dish and one table, and its website's key. */
const restaurant = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client);
  const outlet = await client.outlet.create({ propertyId: place.property.id, name: 'Restaurant' });
  const dish = await client.outlet.addItem({ outletId: outlet.id, name: 'Buuz', price: 9_000_00 });
  const [table] = await client.outlet.addTables({ outletId: outlet.id, names: ['5'] });
  const key = await websiteKey(client, place.property.id);

  return { org, client, outlet, dish, table: table?.id ?? '', key };
};

describe('guest orders from a table’s QR code', () => {
  it('shows the table’s menu and takes an order once however often it is sent', async () => {
    const { client, outlet, dish, table, key } = await restaurant();

    const menu = await call(`/tables/${table}`, key);

    expect(menu.status).toBe(200);
    expect(menu.body).toMatchObject({
      name: '5',
      outletName: 'Restaurant',
      currency: 'MNT',
      dishes: [{ id: dish.id, name: 'Buuz', price: 9_000_00 }],
    });

    const body = { lines: [{ dishId: dish.id, quantity: 2 }], idempotencyKey: 'order-key-1' };

    const [first, again] = await Promise.all([
      call(`/tables/${table}/orders`, key, body),
      call(`/tables/${table}/orders`, key, body),
    ]);

    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ status: 'pending', tableName: '5', total: 18_000_00 });
    expect(first.body.payment).toMatchObject({ amount: 18_000_00 });
    expect(Order.parse(again.body).id).toBe(Order.parse(first.body).id);

    // Staff and the kitchen see nothing until it is paid.
    await expect(client.check.list({ propertyId: outlet.propertyId })).resolves.toMatchObject({
      items: [],
    });
  });

  it('sends a paid order to the kitchen as a check closed on the folio the guest paid', async () => {
    const { org, client, outlet, dish, table, key } = await restaurant();

    const placed = Order.parse(
      (
        await call(`/tables/${table}/orders`, key, {
          lines: [{ dishId: dish.id, quantity: 1, note: 'No onion' }],
          idempotencyKey: 'order-key-2',
        })
      ).body,
    );

    const [invoice] = payableInvoices(org);

    await paidInCore(org, invoice?.id ?? '');

    await expect(call(`/orders/${placed.id}`, key)).resolves.toMatchObject({
      status: 200,
      body: { status: 'preparing' },
    });

    const { items } = await client.check.list({ propertyId: outlet.propertyId });

    expect(items).toMatchObject([{ status: 'closed', tableName: '5', total: 9_000_00 }]);
    await expect(client.kitchen.tickets({ outletId: outlet.id })).resolves.toMatchObject([
      { tableName: '5', lines: [{ name: 'Buuz', note: 'No onion', status: 'sent' }] },
    ]);
    await expect(client.folio.get({ id: items[0]?.folioId ?? '' })).resolves.toMatchObject({
      status: 'closed',
    });
  });

  it('still sends a paid order whose table was taken off the floor, at no table', async () => {
    const { org, client, outlet, dish, table, key } = await restaurant();

    await call(`/tables/${table}/orders`, key, {
      lines: [{ dishId: dish.id, quantity: 1, note: '' }],
      idempotencyKey: 'order-key-gone',
    });

    const [standing] = await client.outlet.tables({ outletId: outlet.id });

    await client.outlet.removeHall({ id: standing?.hallId ?? '' });

    const [invoice] = payableInvoices(org);

    await paidInCore(org, invoice?.id ?? '');
    await expect(client.check.list({ propertyId: outlet.propertyId })).resolves.toMatchObject({
      items: [{ status: 'closed', tableId: null, tableName: '', total: 9_000_00 }],
    });
  });

  it('answers only for its own property’s tables, and only with the restaurant API on', async () => {
    const { client, table } = await restaurant();
    const other = await restaurant();

    await expect(call(`/tables/${table}`, other.key)).resolves.toMatchObject({ status: 404 });

    const place = await hotel(client);
    const off = await websiteKey(client, place.property.id, { access: ['catalog'] });

    await expect(call(`/tables/${table}`, off)).resolves.toMatchObject({
      status: 403,
      body: { code: 'API_OFF' },
    });
  });

  it('shows the kitchen the guest’s note for the whole order', async () => {
    const { org, outlet, dish, table, key } = await restaurant();

    await call(`/tables/${table}/orders`, key, {
      lines: [{ dishId: dish.id, quantity: 1 }],
      note: '  Nut allergy  ',
      idempotencyKey: 'order-note',
    });

    const [invoice] = payableInvoices(org);

    await paidInCore(org, invoice?.id ?? '');
    await expect(clientAs(org).kitchen.tickets({ outletId: outlet.id })).resolves.toMatchObject([
      { tableName: '5', waiter: '', orderNote: 'Nut allergy' },
    ]);
  });

  it('stops taking payment for an order fifteen minutes after it was placed', async () => {
    const { org, dish, table, key } = await restaurant();
    const body = { lines: [{ dishId: dish.id, quantity: 1 }], idempotencyKey: 'order-late' };
    const placed = Order.parse((await call(`/tables/${table}/orders`, key, body)).body);
    const start = Date.now();

    vi.useFakeTimers({ toFake: ['Date'], now: start + 10 * 60_000 + 30_000 });
    await expect(call(`/orders/${placed.id}/pay`, key, {})).resolves.toMatchObject({
      status: 200,
      body: { amount: 9_000_00 },
    });
    // It answers the invoice asked for with the order, which lapses with the order.
    expect(payableInvoices(org)).toMatchObject([{ expiresInMinutes: 14 }]);

    vi.setSystemTime(start + 14 * 60_000 + 30_000);
    await expect(call(`/orders/${placed.id}`, key)).resolves.toMatchObject({
      body: { status: 'expired' },
    });
    await expect(call(`/orders/${placed.id}/pay`, key, {})).resolves.toMatchObject({
      status: 409,
      body: { code: 'WRONG_STATUS', message: 'This order expired: order again' },
    });
    await expect(call(`/tables/${table}/orders`, key, body)).resolves.toMatchObject({
      status: 200,
      body: { id: placed.id, status: 'expired', payment: null },
    });
  });

  it('follows the kitchen: preparing until every dish is ready, served once every one is', async () => {
    const { org, client, outlet, dish, table, key } = await restaurant();

    const tsuivan = await client.outlet.addItem({
      outletId: outlet.id,
      name: 'Tsuivan',
      price: 12_000_00,
    });

    const placed = await call(`/tables/${table}/orders`, key, {
      lines: [
        { dishId: tsuivan.id, quantity: 1 },
        { dishId: dish.id, quantity: 2 },
      ],
      idempotencyKey: 'order-two',
    });

    expect(placed).toMatchObject({
      status: 200,
      body: {
        status: 'pending',
        total: 30_000_00,
        lines: [
          { name: 'Tsuivan', quantity: 1, unitPrice: 12_000_00 },
          { name: 'Buuz', quantity: 2, unitPrice: 9_000_00 },
        ],
      },
    });

    const { id } = Order.parse(placed.body);
    const [invoice] = payableInvoices(org);

    await paidInCore(org, invoice?.id ?? '');

    const [ticket] = await client.kitchen.tickets({ outletId: outlet.id });
    const [first, second] = ticket?.lines.map((line) => line.id) ?? [];

    const statusAfter = async (lineId: string | undefined, status: 'ready' | 'served') => {
      await client.kitchen.mark({ outletId: outlet.id, lineIds: [lineId ?? ''], status });

      return Order.parse((await call(`/orders/${id}`, key)).body).status;
    };

    await expect(statusAfter(first, 'ready')).resolves.toBe('preparing');
    await expect(statusAfter(second, 'ready')).resolves.toBe('ready');
    await expect(statusAfter(first, 'served')).resolves.toBe('ready');
    await expect(statusAfter(second, 'served')).resolves.toBe('served');
  });

  it('takes no second payment, nor one asked for again with the same key', async () => {
    const { org, dish, table, key } = await restaurant();
    const body = { lines: [{ dishId: dish.id, quantity: 1 }], idempotencyKey: 'order-paid' };
    const { id } = Order.parse((await call(`/tables/${table}/orders`, key, body)).body);
    const [invoice] = payableInvoices(org);

    // Less than the order costs reaches its folio first: the kitchen waits for the rest.
    const part = await fakeCore.forOrg(org).payments.createInvoice({
      amount: 1,
      referenceType: 'pms_folio',
      referenceId: invoice?.referenceId ?? '',
    });

    await paidInCore(org, part.id);
    await expect(call(`/orders/${id}`, key)).resolves.toMatchObject({
      status: 200,
      body: { status: 'pending' },
    });

    await paidInCore(org, invoice?.id ?? '');
    await expect(call(`/orders/${id}/pay`, key, {})).resolves.toMatchObject({
      status: 409,
      body: { code: 'WRONG_STATUS', message: 'This order is paid', data: { status: 'paid' } },
    });
    await expect(call(`/tables/${table}/orders`, key, body)).resolves.toMatchObject({
      status: 200,
      body: { id, status: 'preparing', payment: null },
    });

    const other = await call(`/tables/${table}/orders`, key, {
      ...body,
      idempotencyKey: 'order-paid-again',
    });

    expect(other).toMatchObject({ status: 200, body: { status: 'pending' } });
    expect(Order.parse(other.body).id).not.toBe(id);
  });

  it('refuses an order unknown here, and a dish not on this outlet’s menu', async () => {
    const { client, outlet, table, key } = await restaurant();
    const property = (await client.outlet.get({ id: outlet.id })).propertyId;
    const bar = await client.outlet.create({ propertyId: property, name: 'Bar' });
    const beer = await client.outlet.addItem({ outletId: bar.id, name: 'Beer', price: 5_000_00 });

    await expect(call(`/orders/${crypto.randomUUID()}`, key)).resolves.toMatchObject({
      status: 404,
      body: { code: 'NOT_FOUND', data: { record: 'check' } },
    });
    await expect(
      call(`/tables/${table}/orders`, key, {
        lines: [{ dishId: beer.id, quantity: 1 }],
        idempotencyKey: 'order-beer',
      }),
    ).resolves.toMatchObject({
      status: 404,
      body: { code: 'NOT_FOUND', message: 'No such outlet item', data: { record: 'outlet_item' } },
    });
  });

  it('lapses an order when under a minute of its fifteen is left', async () => {
    const { dish, table, key } = await restaurant();

    const placed = await call(`/tables/${table}/orders`, key, {
      lines: [{ dishId: dish.id, quantity: 1 }],
      idempotencyKey: 'order-edge',
    });

    const { id, expiresAt } = z
      .object({ id: z.string(), expiresAt: z.iso.datetime() })
      .parse(placed.body);

    const lapses = new Date(expiresAt).getTime() - 60_000;

    vi.useFakeTimers({ toFake: ['Date'], now: lapses });
    await expect(call(`/orders/${id}`, key)).resolves.toMatchObject({
      body: { status: 'pending' },
    });
    vi.setSystemTime(lapses + 1);
    await expect(call(`/orders/${id}`, key)).resolves.toMatchObject({
      body: { status: 'expired' },
    });
  });

  it('refuses a visitor’s 21st order or payment in a minute, and not another visitor’s', async () => {
    const { table, key } = await restaurant();
    const orderId = crypto.randomUUID();

    /** Posts an empty body to `path` as the visitor at `visitor`, and answers its status. */
    const postAs = async (path: string, visitor: string) => {
      const response = await fetch(`${address()}/portal/v1${path}`, {
        method: 'POST',
        headers: {
          'x-portal-token': key,
          'x-visitor-ip': visitor,
          'content-type': 'application/json',
        },
        body: '{}',
      });

      await response.arrayBuffer();

      return response.status;
    };

    for (const path of [`/tables/${table}/orders`, `/orders/${orderId}/pay`]) {
      const statuses: number[] = [];

      for (let attempt = 0; attempt < 21; attempt += 1) {
        statuses.push(await postAs(path, '203.0.113.7'));
      }

      expect(statuses.filter((status) => status === 429)).toHaveLength(1);
      expect(statuses[20]).toBe(429);
      expect(await postAs(path, '203.0.113.8')).not.toBe(429);
    }
  });
});
