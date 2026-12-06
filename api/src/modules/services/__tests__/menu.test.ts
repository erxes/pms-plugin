import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { addProduct, coreProduct, coreProducts, setCoreDown } from '#/test/fake-core.ts';
import { clientAs, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

/** ₮80,000 in the currency's smallest unit. */
const MASSAGE = 8_000_000;

const withMassage = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client);

  const massage = addProduct(org, {
    name: 'Massage',
    kind: 'service',
    price: MASSAGE,
    currency: 'MNT',
  });

  return { org, client, place, propertyId: place.property.id, massage: await massage };
};

describe('service menu', () => {
  it('pages service records without changing the menu list', async () => {
    const { client, propertyId, massage } = await withMassage();
    const first = await client.service.create({ propertyId, productId: massage.id });
    const next = await client.service.create({ propertyId, name: 'Sauna', price: MASSAGE });

    await expect(client.service.page({ propertyId, limit: 1 })).resolves.toEqual({
      items: [next],
      nextCursor: next.id,
      totalCount: 2,
    });
    await expect(client.service.page({ propertyId, cursor: next.id, limit: 1 })).resolves.toEqual({
      items: [first],
      nextCursor: null,
    });
    await expect(client.service.list({ propertyId })).resolves.toEqual([first, next]);
    await expect(clientAs(newOrg()).service.page({ propertyId })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      data: { record: 'property' },
    });
  });

  it("puts an erxes product on a property's menu under its name and price", async () => {
    const { client, propertyId, massage } = await withMassage();
    const line = await client.service.create({ propertyId, productId: massage.id });

    expect(line).toMatchObject({
      propertyId,
      productId: massage.id,
      name: 'Massage',
      description: '',
      price: MASSAGE,
      currency: 'MNT',
      active: true,
      opensAt: null,
      closesAt: null,
      durationMinutes: null,
    });
    await expect(client.service.list({ propertyId })).resolves.toEqual([line]);
  });

  it("takes the hotel's own price and description", async () => {
    const { client, propertyId, massage } = await withMassage();

    await expect(
      client.service.create({
        propertyId,
        productId: massage.id,
        price: 6_000_000,
        description: 'Sixty minutes, oils included',
      }),
    ).resolves.toMatchObject({ price: 6_000_000, description: 'Sixty minutes, oils included' });
  });

  it('stores service hours and duration per property and lets the desk clear them', async () => {
    const { client, propertyId, massage } = await withMassage();
    const hours = { opensAt: '09:00', closesAt: '18:30', durationMinutes: 90 };
    const line = await client.service.create({ propertyId, productId: massage.id, ...hours });

    expect(line).toMatchObject(hours);
    await expect(client.service.update({ id: line.id, closesAt: '24:60' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await client.service.update({ id: line.id, durationMinutes: 45 });
    await expect(client.service.list({ propertyId })).resolves.toMatchObject([
      { ...hours, durationMinutes: 45 },
    ]);
    const cleared = { opensAt: null, closesAt: null, durationMinutes: null };
    await client.service.update({ id: line.id, ...cleared });
    await expect(client.service.get({ id: line.id })).resolves.toMatchObject(cleared);
  });

  it('refuses a product priced in another currency, unless the hotel prices it', async () => {
    const { org, client, propertyId } = await withMassage();
    const spa = await addProduct(org, { name: 'Spa day', price: 5000, currency: 'USD' });

    await expect(client.service.create({ propertyId, productId: spa.id })).rejects.toMatchObject({
      code: 'CURRENCY_MISMATCH',
      data: { currency: 'MNT' },
    });
    await expect(
      client.service.create({ propertyId, productId: spa.id, price: 15_000_000 }),
    ).resolves.toMatchObject({ price: 15_000_000, currency: 'MNT' });
  });

  it('refuses the same product twice on one menu', async () => {
    const { client, org, propertyId, massage } = await withMassage();

    await client.service.create({ propertyId, productId: massage.id });

    await expect(
      client.service.create({ propertyId, productId: massage.id }),
    ).rejects.toMatchObject({ code: 'TAKEN', data: { field: 'productId' } });
    expect(coreProduct(org, massage.id)?.archivedAt).toBeNull();
  });

  it('takes back a newly created core product if PostgreSQL refuses the menu line', async () => {
    const { client, org, propertyId, massage } = await withMassage();
    const description = 'Embedded\u0000null';

    // Core's product has no PMS description. PostgreSQL rejects that description at the next step.
    await expect(
      client.service.create({ propertyId, name: 'Sauna', price: 100, description }),
    ).rejects.toMatchObject({ cause: { code: '22021' } });

    await expect(client.service.list({ propertyId })).resolves.toEqual([]);

    const sauna = coreProducts(org).find((product) => product.name === 'Sauna');

    expect(sauna?.archivedAt).toBeTruthy();
    expect(coreProduct(org, massage.id)?.archivedAt).toBeNull();
  });

  it('changes a price and takes a line off the menu without losing it', async () => {
    const { client, propertyId, massage } = await withMassage();
    const line = await client.service.create({ propertyId, productId: massage.id });

    await expect(
      client.service.update({ id: line.id, price: 9_000_000, active: false }),
    ).resolves.toMatchObject({ price: 9_000_000, active: false });
    await expect(client.service.list({ propertyId, active: true })).resolves.toEqual([]);
    await expect(client.service.list({ propertyId })).resolves.toMatchObject([
      { id: line.id, active: false },
    ]);
  });

  it('keeps local price and description edits available when erxes products cannot be reached', async () => {
    const { org, client, propertyId, massage } = await withMassage();
    const line = await client.service.create({ propertyId, productId: massage.id });

    setCoreDown(org, true);

    try {
      await expect(
        client.service.update({
          id: line.id,
          name: line.name,
          price: 7_000_000,
          description: 'Includes towels',
        }),
      ).resolves.toMatchObject({
        name: line.name,
        price: 7_000_000,
        description: 'Includes towels',
      });
      await expect(
        client.service.update({ id: line.id, description: 'Towels can be requested' }),
      ).resolves.toMatchObject({ description: 'Towels can be requested' });
    } finally {
      setCoreDown(org, false);
    }

    expect(coreProduct(org, massage.id)).toMatchObject({ name: line.name, price: MASSAGE });
  });

  it('adds a service by name and price, and erxes gets its product', async () => {
    const { org, client, propertyId } = await withMassage();

    const sauna = await client.service.create({
      propertyId,
      name: 'Sauna',
      price: 5_000_000,
      description: 'One hour',
    });

    expect(sauna).toMatchObject({
      name: 'Sauna',
      price: 5_000_000,
      currency: 'MNT',
      description: 'One hour',
      propertyName: 'Test Hotel',
      active: true,
    });
    expect(coreProduct(org, sauna.productId)).toMatchObject({
      name: 'Sauna',
      kind: 'service',
      code: null,
      categoryId: null,
      imageIds: [],
      price: 5_000_000,
      currency: 'MNT',
      plugins: ['pms'],
    });
    await expect(client.service.get({ id: sauna.id })).resolves.toEqual(sauna);
  });

  it('needs a name and a price, or a product, to add a service', async () => {
    const { client, propertyId } = await withMassage();

    await expect(client.service.create({ propertyId })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(client.service.create({ propertyId, name: 'Sauna' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(client.service.create({ propertyId, price: 100 })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('creates the core product with the optional details from the service draft', async () => {
    const { client, propertyId, org } = await withMassage();
    const details = { code: 'SPA-1', categoryId: 'spa', imageIds: ['front', 'room'] };
    const line = await client.service.create({ propertyId, name: 'Sauna', price: 100, ...details });

    expect(coreProduct(org, line.productId)).toMatchObject(details);
  });

  it('renames a service and its erxes product together', async () => {
    const { org, client, propertyId, massage } = await withMassage();
    const line = await client.service.create({ propertyId, productId: massage.id });

    await expect(
      client.service.update({ id: line.id, name: 'Thai massage' }),
    ).resolves.toMatchObject({ name: 'Thai massage', price: MASSAGE });
    expect(coreProduct(org, massage.id)?.name).toBe('Thai massage');

    await expect(client.service.list({ propertyId })).resolves.toMatchObject([
      { id: line.id, name: 'Thai massage' },
    ]);
  });

  it('gives the erxes product a code and a category, and takes them off again', async () => {
    const { org, client, propertyId, massage } = await withMassage();
    const line = await client.service.create({ propertyId, productId: massage.id });

    await client.service.update({ id: line.id, code: 'SPA-1', categoryId: 'spa' });
    expect(coreProduct(org, massage.id)).toMatchObject({ code: 'SPA-1', categoryId: 'spa' });

    await client.service.update({ id: line.id, code: null, categoryId: null });
    expect(coreProduct(org, massage.id)).toMatchObject({ code: null, categoryId: null });

    await client.service.update({ id: line.id, imageIds: ['front', 'room'] });
    expect(coreProduct(org, massage.id)?.imageIds).toEqual(['front', 'room']);
  });

  it('lists the orders of one service', async () => {
    const { client, place, propertyId, massage } = await withMassage();
    const line = await client.service.create({ propertyId, productId: massage.id });
    const pool = await client.service.create({ propertyId, name: 'Pool', price: 100 });

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 2),
      roomId: place.rooms[0]?.id,
      guests: [guest],
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: reservation.id });
    await client.serviceOrder.create({ reservationId: reservation.id, serviceId: line.id });
    await client.serviceOrder.create({ reservationId: reservation.id, serviceId: pool.id });

    const { items } = await client.serviceOrder.list({ propertyId, serviceId: pool.id });

    expect(items).toMatchObject([{ name: 'Pool', serviceId: pool.id }]);
  });

  it('lists one property’s services, and finds them by name within it', async () => {
    const { client, propertyId, massage } = await withMassage();
    const elsewhere = await hotel(client);

    await client.service.create({ propertyId, productId: massage.id });
    await client.service.create({ propertyId: elsewhere.property.id, name: 'Pool', price: 100 });

    await expect(client.service.list({ propertyId })).resolves.toMatchObject([{ name: 'Massage' }]);
    await expect(client.service.list({ propertyId: elsewhere.property.id })).resolves.toMatchObject(
      [{ name: 'Pool' }],
    );
    await expect(
      client.service.list({ propertyId: elsewhere.property.id, search: 'poo' }),
    ).resolves.toMatchObject([{ name: 'Pool' }]);
    await expect(client.service.list({ propertyId, search: 'poo' })).resolves.toEqual([]);
  });

  it('shows another organisation nothing and lets only menu managers change it', async () => {
    const { org, client, propertyId, massage } = await withMassage();
    const line = await client.service.create({ propertyId, productId: massage.id });
    const viewer = clientAs(org, [PERMISSIONS.view, PERMISSIONS.serviceView]);

    await expect(clientAs(newOrg()).service.list({ propertyId })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      data: { record: 'property' },
    });
    await expect(viewer.service.list({ propertyId })).resolves.toEqual([line]);
    await expect(viewer.service.update({ id: line.id, active: false })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
    await expect(viewer.service.update({ id: line.id, opensAt: '10:00' })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
  });
});
