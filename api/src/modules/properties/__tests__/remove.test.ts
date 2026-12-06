import { describe, expect, it } from 'vite-plus/test';
import { fakePortals } from '#/test/fake-portals.ts';
import { clientAs, hotel, newOrg, stayOf } from '#/test/helpers.ts';

describe('deleting a property', () => {
  it('deletes one nobody booked, with its rooms and rates, and takes its website off its portal', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const id = place.property.id;

    await client.website.setPortal({
      propertyId: id,
      portal: { kind: 'new', name: 'Test Hotel', origins: ['https://book.example.mn'] },
    });
    expect((await fakePortals(org).list()).data[0]?.plugins).toEqual(['pms']);

    // A restaurant with a hall of tables goes with it.
    const outlet = await client.outlet.create({ propertyId: id, name: 'Restaurant' });

    await client.outlet.addTables({ outletId: outlet.id, names: ['1', '2'] });

    await expect(clientAs(org, ['pms.view']).property.remove({ id })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
    await expect(clientAs(newOrg()).property.remove({ id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    await expect(client.property.remove({ id })).resolves.toEqual({ id });

    await expect(client.property.get({ id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(client.room.list({ propertyId: id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      data: { record: 'property' },
    });
    // The portal and its accounts stay the organisation's, with no hotel website on it.
    expect((await fakePortals(org).list()).data).toMatchObject([
      { name: 'Test Hotel', plugins: [] },
    ]);
    await expect(client.property.remove({ id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('keeps one with a reservation, even a cancelled one: it is archived instead', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const id = place.property.id;
    const reservation = await client.reservation.create({ ...stayOf(place, 3, 5), confirm: true });

    await client.reservation.cancel({ id: reservation.id, reason: 'Closing' });

    await expect(client.property.remove({ id })).rejects.toMatchObject({
      code: 'PROPERTY_HAS_HISTORY',
      data: { reservations: 1 },
    });
    await expect(client.property.get({ id })).resolves.toMatchObject({ id });
  });
});
