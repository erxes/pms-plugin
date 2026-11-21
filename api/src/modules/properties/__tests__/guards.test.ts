import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { settings } from '#/db/schema/property.ts';
import { addProduct } from '#/test/fake-core.ts';
import { clientAs, hotel, newOrg, stayOf } from '#/test/helpers.ts';

describe('a property in use', () => {
  it('adds and restores properties even when the organisation previously used single mode', async () => {
    const org = newOrg();
    const client = clientAs(org);

    const add = (code: string) =>
      client.property.create({ code, name: code, timezone: 'UTC', currency: 'MNT' });

    await client.settings.get();
    await withOrg(org, async (tx) => {
      await tx.update(settings).set({ propertyMode: 'single' });
    });

    const [first] = await Promise.all([add('ONE'), add('TWO')]);
    await client.property.setArchived({ id: first.id, archived: true });
    await add('THREE');
    await add('FOUR');
    await expect(
      client.property.setArchived({ id: first.id, archived: false }),
    ).resolves.toMatchObject({ status: 'active' });
    const { items } = await client.property.list();
    expect(
      items
        .filter(({ status }) => status === 'active')
        .map(({ code }) => code)
        .toSorted(),
    ).toEqual(['FOUR', 'ONE', 'THREE', 'TWO']);
    await expect(clientAs(newOrg()).property.list()).resolves.toMatchObject({ items: [] });
    await expect(
      clientAs(org, ['pms.view']).property.create({
        code: 'FIVE',
        name: 'FIVE',
        timezone: 'UTC',
        currency: 'MNT',
      }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });

  it('changes currency only while nothing is priced or booked in it', async () => {
    const client = clientAs(newOrg());

    const empty = await client.property.create({
      code: 'NEW',
      name: 'Just opened',
      timezone: 'UTC',
      currency: 'MNT',
    });

    await expect(client.property.update({ id: empty.id, currency: 'USD' })).resolves.toMatchObject({
      currency: 'USD',
    });

    const place = await hotel(client);

    await expect(
      client.property.update({ id: place.property.id, currency: 'USD' }),
    ).rejects.toMatchObject({ code: 'CURRENCY_IN_USE', data: { currency: 'MNT' } });
    // The same currency sent again is no change.
    await expect(
      client.property.update({ id: place.property.id, currency: 'MNT', name: 'Renamed' }),
    ).resolves.toMatchObject({ name: 'Renamed', currency: 'MNT' });
  });

  it('is not archived under reservations still to come', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const id = place.property.id;
    const reservation = await client.reservation.create({ ...stayOf(place, 3, 5), confirm: true });

    await expect(client.property.setArchived({ id, archived: true })).rejects.toMatchObject({
      code: 'PROPERTY_IN_USE',
      data: { reservations: 1 },
    });

    await client.reservation.cancel({ id: reservation.id, reason: 'Closing' });

    await expect(client.property.setArchived({ id, archived: true })).resolves.toMatchObject({
      status: 'archived',
    });
  });

  it('will not take a name for a menu line that sells a product erxes has', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const massage = await addProduct(org, { name: 'Massage', price: 8_000_000 });

    await expect(
      client.service.create({
        propertyId: place.property.id,
        productId: massage.id,
        name: 'Deep tissue',
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});
