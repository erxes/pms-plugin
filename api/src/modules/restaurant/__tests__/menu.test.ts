import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { eventsTo } from '#/test/core-events.ts';
import { addProduct, coreProduct, editProduct } from '#/test/fake-core.ts';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';
import { servedApp } from '#/test/website.ts';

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

const deliver = eventsTo(servedApp());

describe('the point of sale’s outlets and menu', () => {
  it('keeps the quick notes a waiter taps, in order, each once', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);

    const outlet = await client.outlet.create({
      propertyId: place.property.id,
      name: 'Restaurant',
      quickNotes: ['No onion', ' Spicy ', 'No onion'],
    });

    expect(outlet.quickNotes).toEqual(['No onion', 'Spicy']);
    await expect(
      client.outlet.update({ id: outlet.id, quickNotes: ['Well done'] }),
    ).resolves.toMatchObject({ quickNotes: ['Well done'] });
  });

  it('describes a dish once for every outlet that sells it', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const kitchen = await client.outlet.create({ propertyId: place.property.id, name: 'Kitchen' });
    const bar = await client.outlet.create({ propertyId: place.property.id, name: 'Bar' });

    const soup = await client.outlet.addItem({
      outletId: kitchen.id,
      name: 'Soup',
      price: 10_000_00,
      description: 'Beef and noodles',
      prepMinutes: 15,
      dietary: ['spicy', 'spicy'],
    });

    expect(soup).toMatchObject({
      description: 'Beef and noodles',
      prepMinutes: 15,
      dietary: ['spicy'],
    });

    const atBar = await client.outlet.addItem({
      outletId: bar.id,
      productId: soup.productId,
      price: 12_000_00,
    });

    expect(atBar).toMatchObject({
      description: 'Beef and noodles',
      prepMinutes: 15,
      price: 12_000_00,
    });

    await client.outlet.updateItem({ id: atBar.id, dietary: ['vegetarian'], prepMinutes: null });

    await expect(client.outlet.getItem({ id: soup.id })).resolves.toMatchObject({
      dietary: ['vegetarian'],
      prepMinutes: null,
      price: 10_000_00,
    });
    await expect(client.outlet.menu({ productId: soup.productId })).resolves.toMatchObject({
      items: [{ outletName: 'Bar' }, { outletName: 'Kitchen' }],
    });

    const { ids } = await client.outlet.setActive({ ids: [soup.id, atBar.id], active: false });

    expect(ids.toSorted()).toEqual([soup.id, atBar.id].toSorted());
    await expect(client.outlet.items({ outletId: bar.id, active: true })).resolves.toEqual([]);
  });

  it('keeps each line’s category and main image from its erxes product', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);

    const outlet = await client.outlet.create({
      propertyId: place.property.id,
      name: 'Restaurant',
    });

    const tsuivan = await client.outlet.addItem({
      outletId: outlet.id,
      name: 'Tsuivan',
      price: 18_000_00,
      categoryId: 'mains',
      imageIds: ['file-1', 'file-2'],
    });

    expect(tsuivan).toMatchObject({
      categoryId: 'mains',
      imageId: 'file-1',
      outletName: 'Restaurant',
      propertyName: place.property.name,
    });
    expect(coreProduct(org, tsuivan.productId)).toMatchObject({
      categoryId: 'mains',
      imageIds: ['file-1', 'file-2'],
    });

    // Changed here, the product changes in erxes; changed in erxes, the line follows.
    await expect(
      client.outlet.updateItem({ id: tsuivan.id, categoryId: 'soups', imageIds: ['file-2'] }),
    ).resolves.toMatchObject({ categoryId: 'soups', imageId: 'file-2' });
    expect(coreProduct(org, tsuivan.productId)).toMatchObject({ categoryId: 'soups' });
    await expect(client.outlet.categoryCounts({ propertyId: place.property.id })).resolves.toEqual([
      { categoryId: 'soups', count: 1 },
    ]);

    await editProduct(org, tsuivan.productId, { categoryId: null, imageIds: [] });
    await expect(
      deliver(org, 'core.product.updated', { entityId: tsuivan.productId }),
    ).resolves.toBe(204);
    await expect(client.outlet.getItem({ id: tsuivan.id })).resolves.toMatchObject({
      categoryId: null,
      imageId: null,
      name: 'Tsuivan',
    });

    const tea = await addProduct(org, { name: 'Tea', price: 3_000_00, categoryId: 'drinks' });

    await expect(
      client.outlet.addItem({ outletId: outlet.id, productId: tea.id }),
    ).resolves.toMatchObject({ categoryId: 'drinks', price: 3_000_00 });
  });

  it('lists every outlet’s menu a page at a time, by property and outlet', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const kitchen = await client.outlet.create({ propertyId: place.property.id, name: 'Kitchen' });
    const bar = await client.outlet.create({ propertyId: place.property.id, name: 'Bar' });

    for (const name of ['Soup', 'Salad', 'Steak']) {
      await client.outlet.addItem({ outletId: kitchen.id, name, price: 10_000_00 });
    }

    const beer = await client.outlet.addItem({ outletId: bar.id, name: 'Beer', price: 8_000_00 });

    await client.outlet.updateItem({ id: beer.id, active: false });

    const first = await client.outlet.menu({ propertyId: place.property.id, limit: 3 });

    expect(first.items.map((item) => item.name)).toEqual(['Beer', 'Steak', 'Salad']);

    const rest = await client.outlet.menu({
      propertyId: place.property.id,
      limit: 3,
      cursor: first.nextCursor ?? '',
    });

    expect(rest).toMatchObject({
      items: [{ name: 'Soup', outletName: 'Kitchen' }],
      nextCursor: null,
    });
    await expect(client.outlet.menu({ outletId: bar.id })).resolves.toMatchObject({
      items: [{ name: 'Beer', active: false }],
    });
    await expect(client.outlet.menu({ active: true, search: 'S' })).resolves.toMatchObject({
      items: [{ name: 'Steak' }, { name: 'Salad' }, { name: 'Soup' }],
    });
    await expect(clientAs(newOrg()).outlet.menu({})).resolves.toMatchObject({ items: [] });
  });
});
