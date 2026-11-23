import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { eventsTo } from '#/test/core-events.ts';
import {
  addCustomer,
  addProduct,
  archiveInCore,
  coreProducts,
  deleteInCore,
  editCustomer,
  mergeInCore,
  setCoreDown,
} from '#/test/fake-core.ts';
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

describe('event delivery', () => {
  it('ignores events missing the right subject and lets core retry a temporary failure', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const person = await client.guest.create({ firstName: 'Saraa' });
    const subjectId = person.customerId;

    editCustomer(org, subjectId, { firstName: 'Nomin' });
    await expect(deliver(org, 'core.customer.updated', {})).resolves.toBe(204);
    await expect(
      deliver(org, 'core.customer.updated', { subjectType: 'company', subjectId }),
    ).resolves.toBe(204);
    await expect(deliver(org, 'core.customer.custom_field_changed', { subjectId })).resolves.toBe(
      204,
    );
    await expect(deliver(org, 'core.product.updated', {})).resolves.toBe(204);

    await expect(client.guest.get({ customerId: subjectId })).resolves.toMatchObject({
      name: 'Saraa',
    });

    setCoreDown(org, true);
    await expect(deliver(org, 'core.customer.updated', { subjectId })).resolves.toBe(500);
    setCoreDown(org, false);

    await expect(deliver(org, 'core.customer.updated', { subjectId })).resolves.toBe(204);
    await expect(client.guest.get({ customerId: subjectId })).resolves.toMatchObject({
      name: 'Nomin',
    });
  });
});

describe('what erxes takes away', () => {
  it('takes a menu line off sale when erxes archives or removes its product', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const massage = await addProduct(org, { name: 'Massage', price: 8_000_000 });
    const pool = await addProduct(org, { name: 'Pool', price: 2_000_000 });
    const propertyId = place.property.id;

    await client.service.create({ propertyId, productId: massage.id });
    await client.service.create({ propertyId, productId: pool.id });

    await archiveInCore(org, massage.id);
    deleteInCore(org, pool.id);

    await expect(deliver(org, 'core.product.archived', { entityId: massage.id })).resolves.toBe(
      204,
    );
    await expect(deliver(org, 'core.product.updated', { entityId: pool.id })).resolves.toBe(204);

    await expect(client.service.list({ propertyId, active: true })).resolves.toEqual([]);
    await expect(client.service.list({ propertyId, active: false })).resolves.toHaveLength(2);
  });

  it('shows the kept customer under their own name after a merge', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const twin = await client.guest.create({ firstName: 'Bat', lastName: 'B.', phone: '99110011' });
    const kept = addCustomer(org, { firstName: 'Bat', lastName: 'Bold', primaryPhone: '88001122' });

    mergeInCore(org, kept.id, [twin.customerId]);

    await expect(
      deliver(org, 'core.customer.merged', {
        subjectId: kept.id,
        payload: { mergedIds: [twin.customerId] },
      }),
    ).resolves.toBe(204);

    await expect(client.guest.get({ customerId: kept.id })).resolves.toMatchObject({
      name: 'Bat Bold',
      phone: '88001122',
    });
  });

  it('leaves no product in erxes for a room type or a menu line that was not saved', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const propertyId = place.property.id;
    const suite = { propertyId, code: 'STE', name: 'Suite' };

    // Both pass the first look for the code; only one can keep it.
    const made = await Promise.allSettled([
      client.roomType.create(suite),
      client.roomType.create(suite),
    ]);

    expect(made.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);

    await expect(client.roomType.create(suite)).rejects.toMatchObject({
      code: 'TAKEN',
      data: { field: 'code' },
      message: 'Another room type has the code STE',
    });

    const sauna = { propertyId, name: 'Sauna', price: 3_000_000 };

    await client.service.create(sauna);

    const live = (name: string) =>
      coreProducts(org).filter((product) => product.name === name && !product.archivedAt);

    expect(live('Suite')).toHaveLength(1);
    expect(live('Sauna')).toHaveLength(1);
  });
});
