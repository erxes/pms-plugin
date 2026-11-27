import { sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { db } from '#/db/client.ts';
import { payableInvoices } from '#/test/fake-payments.ts';
import { clientAs, newOrg } from '#/test/helpers.ts';
import { sender, servedApp, websiteKey } from '#/test/website.ts';

const call = sender(servedApp());
const idempotencyKey = 'lost-order-response';
const Order = z.object({ id: z.string(), expiresAt: z.iso.datetime() });

const restaurant = async (org = newOrg()) => {
  const client = clientAs(org);

  const property = await client.property.create({
    code: crypto.randomUUID().slice(0, 8),
    name: 'Saruul',
    currency: 'MNT',
    timezone: 'Asia/Ulaanbaatar',
  });

  const outlet = await client.outlet.create({ propertyId: property.id, name: 'Restaurant' });

  const dish = await client.outlet.addItem({
    outletId: outlet.id,
    name: 'Dumplings',
    translations: { mn: { name: 'Бууз' } },
    price: 500,
  });

  const tables = await client.outlet.addTables({ outletId: outlet.id, names: ['A', 'B'] });
  const path = (index = 0) => `/portal/v1/tables/${tables[index]?.id ?? ''}/orders`;
  const key = await websiteKey(client, property.id);

  const place = (visitor?: string) =>
    call(path(), {
      key,
      visitor,
      body: { idempotencyKey, lines: [{ dishId: dish.id, quantity: 2 }] },
    });

  const recover = () => call(`${path()}/recover`, { key, body: { idempotencyKey } });

  return { org, client, property, key, path, place, recover };
};

describe('recovering a table order after losing its response', () => {
  it('returns null before placement, then the original order in the requested language without a payment', async () => {
    const { org, key, path, place, recover } = await restaurant();
    await expect(recover()).resolves.toEqual({ status: 200, body: null });
    expect(payableInvoices(org)).toHaveLength(0);
    const placed = await place();
    expect(placed).toMatchObject({ status: 200, body: { payment: { amount: 1000 } } });
    const { id, expiresAt } = Order.parse(placed.body);

    const expected = {
      id,
      expiresAt,
      status: 'pending',
      currency: 'MNT',
      tableName: 'A',
      total: 1000,
      lines: [{ name: 'Бууз', quantity: 2, unitPrice: 500, note: '' }],
    };

    await expect(
      call(`${path()}/recover`, { key, body: { idempotencyKey, lang: 'mn' } }),
    ).resolves.toEqual({ status: 200, body: expected });
    await expect(recover()).resolves.toMatchObject({ body: { lines: [{ name: 'Dumplings' }] } });
    const oldPath = path().replace('/portal/v1/', '/public/v1/');
    await expect(call(`${oldPath}/recover`, { key, body: { idempotencyKey } })).resolves.toEqual(
      await recover(),
    );
    await expect(
      call(`${path()}/recover`, { key, body: { idempotencyKey: 'another-order-key' } }),
    ).resolves.toEqual({ status: 200, body: null });
    expect(payableInvoices(org)).toHaveLength(1);
  });

  it('reveals an order only to its own table and property with restaurant access', async () => {
    const { org, client, property, key, path, place } = await restaurant();
    await expect(place()).resolves.toMatchObject({ status: 200 });
    const otherProperty = await restaurant(org);
    const otherOrg = await restaurant();
    const body = { idempotencyKey };

    for (const [orderPath, portalKey] of [
      [path(1), key],
      [path(), otherProperty.key],
      [path(), otherOrg.key],
    ]) {
      await expect(call(`${orderPath}/recover`, { key: portalKey, body })).resolves.toEqual({
        status: 200,
        body: null,
      });
    }

    await expect(call(`${path()}/recover`, { body })).resolves.toMatchObject({ status: 401 });
    await client.website.update({ propertyId: property.id, enabled: true, access: ['catalog'] });
    await expect(call(`${path()}/recover`, { key, body })).resolves.toMatchObject({
      status: 403,
      body: { code: 'API_OFF' },
    });
  });

  it('waits for the order being placed under the same key to commit', async () => {
    const { place, recover } = await restaurant();

    const pending = await db.transaction(async (tx) => {
      await tx.execute(sql`lock table pms_guest_orders in share mode`);
      const placed = place();
      await waitForLock('relation');
      const recovered = recover();
      await waitForLock('advisory');

      return { placed, recovered };
    });

    const placed = await pending.placed;
    const { id } = Order.parse(placed.body);
    await expect(pending.recovered).resolves.toMatchObject({
      status: 200,
      body: { id, status: 'pending' },
    });
  });

  it('limits recovery per visitor without using up their order placements', async () => {
    const { key, path, place } = await restaurant();
    const visitor = '203.0.113.7';

    const lookup = (address: string) =>
      call(`${path()}/recover`, { key, visitor: address, body: { idempotencyKey } });

    for (let request = 0; request < 20; request += 1) {
      await expect(lookup(visitor)).resolves.toEqual({ status: 200, body: null });
    }

    await expect(lookup(visitor)).resolves.toMatchObject({ status: 429 });
    await expect(lookup('203.0.113.8')).resolves.toEqual({ status: 200, body: null });
    await expect(place(visitor)).resolves.toMatchObject({ status: 200, body: { total: 1000 } });
  });
});

const waitForLock = (event: string) =>
  vi.waitFor(
    async () => {
      const { rows } = await db.execute<{ waiting: boolean }>(sql`
    select exists (select from pg_stat_activity where datname = current_database()
      and wait_event_type = 'Lock' and wait_event = ${event}) as waiting
  `);

      expect(rows[0]?.waiting).toBe(true);
    },
    { timeout: 3000, interval: 10 },
  );
