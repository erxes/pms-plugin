import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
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
    const { client, dish, table, key } = await restaurant();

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
    await expect(client.check.list({})).resolves.toMatchObject({ items: [] });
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

    const { items } = await client.check.list({});

    expect(items).toMatchObject([{ status: 'closed', tableName: '5', total: 9_000_00 }]);
    await expect(client.kitchen.tickets({ outletId: outlet.id })).resolves.toMatchObject([
      { tableName: '5', lines: [{ name: 'Buuz', note: 'No onion', status: 'sent' }] },
    ]);
    await expect(client.folio.get({ id: items[0]?.folioId ?? '' })).resolves.toMatchObject({
      status: 'closed',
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
});
