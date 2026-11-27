import type * as Sdk from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { describe, expect, it, vi } from 'vite-plus/test';
import { eventsTo } from '#/test/core-events.ts';
import { addProduct, archiveInCore, coreProduct, refuseNextInCore } from '#/test/fake-core.ts';
import { clientAs, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';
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

const refusal = () => new ORPCError('BAD_GATEWAY', { status: 400, message: 'core was called' });

describe('products erxes keeps', () => {
  it('takes an outlet’s dish off the menu when erxes archives its product', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const soup = await addProduct(org, { name: 'Soup', price: 10_000_00 });
    const outlet = await client.outlet.create({ propertyId: place.property.id, name: 'Kitchen' });
    const dish = await client.outlet.addItem({ outletId: outlet.id, productId: soup.id });

    await archiveInCore(org, soup.id);

    await expect(deliver(org, 'core.product.archived', { entityId: soup.id })).resolves.toBe(204);
    await expect(client.outlet.items({ outletId: outlet.id, active: true })).resolves.toEqual([]);
    await expect(client.outlet.getItem({ id: dish.id })).resolves.toMatchObject({ active: false });
  });

  it('refuses to charge a product erxes archived', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const minibar = await addProduct(org, { name: 'Minibar', price: 5000 });

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: place.rooms[0]?.id,
      guests: [guest],
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: reservation.id });

    const { folio } = await client.reservation.get({ id: reservation.id });

    await archiveInCore(org, minibar.id);

    await expect(
      client.folio.addCharge({ folioId: folio.id, productId: minibar.id }),
    ).rejects.toMatchObject({
      code: 'PRODUCT_ARCHIVED',
      message: 'Minibar is archived in erxes',
    });
  });

  it('marks a product used once, and leaves one already marked as it is', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const propertyId = place.property.id;

    const massage = await addProduct(org, { name: 'Massage', price: 8_000_000 });

    const pool = await addProduct(org, {
      name: 'Pool',
      price: 2_000_000,
      plugins: ['pms', 'sales'],
    });

    await client.service.create({ propertyId, productId: massage.id });
    await client.service.create({ propertyId, productId: pool.id });

    expect(coreProduct(org, massage.id)?.plugins).toEqual(['pms']);
    expect(coreProduct(org, pool.id)?.plugins).toEqual(['pms', 'sales']);
  });

  it('leaves the erxes product alone when an edit changes none of its fields', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);

    const line = await client.service.create({
      propertyId: place.property.id,
      name: 'Sauna',
      price: 3_000_000,
    });

    refuseNextInCore(org, refusal());

    await expect(client.service.update({ id: line.id, price: 3_500_000 })).resolves.toMatchObject({
      price: 3_500_000,
    });

    refuseNextInCore(org, refusal());

    await expect(client.service.update({ id: line.id, name: 'Sauna' })).resolves.toMatchObject({
      name: 'Sauna',
    });
    await expect(client.service.update({ id: line.id, name: 'Steam' })).rejects.toMatchObject({
      message: 'core was called',
    });
  });

  it('gives a room type made without a description an empty one', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);

    const suite = await client.roomType.create({
      propertyId: place.property.id,
      code: 'STE',
      name: 'Suite',
    });

    expect(suite.description).toBe('');
  });
});
