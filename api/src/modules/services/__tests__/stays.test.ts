import { describe, expect, it } from 'vite-plus/test';
import { addProduct } from '#/test/fake-core.ts';
import { clientAs, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

/** A hotel with massage on its menu and one guest checked in. */
const inHouse = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client);
  const product = await addProduct(org, { name: 'Massage', kind: 'service', price: 8_000_000 });

  const massage = await client.service.create({
    propertyId: place.property.id,
    productId: product.id,
  });

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 2),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: reservation.id });

  return { org, client, place, massage, reservation };
};

describe('guests in the house, for an order', () => {
  it('lets service staff find a guest in the house without seeing reservations', async () => {
    const { org, client, place, reservation, massage } = await inHouse();
    const staff = clientAs(org, ['pms.view', 'pms.service.view', 'pms.service.work']);

    await client.reservation.create({ ...stayOf(place, 3, 5), guests: [guest] });

    const propertyId = place.property.id;
    const found = await staff.serviceOrder.inHouse({ propertyId });

    expect(found).toEqual([
      {
        id: reservation.id,
        number: reservation.number,
        propertyId: place.property.id,
        roomNumber: place.rooms[0]?.number,
        guestName: 'Bat Bold',
        customerName: 'Bat Bold',
      },
    ]);
    await expect(
      staff.serviceOrder.inHouse({ propertyId, search: reservation.number }),
    ).resolves.toEqual(found);
    await expect(
      staff.serviceOrder.inHouse({ propertyId, search: 'nobody here' }),
    ).resolves.toEqual([]);
    await expect(
      staff.serviceOrder.create({ reservationId: reservation.id, serviceId: massage.id }),
    ).resolves.toMatchObject({ status: 'requested' });
    await expect(staff.reservation.list({ propertyId: place.property.id })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
    await expect(
      clientAs(org, ['pms.view', 'pms.service.view']).serviceOrder.inHouse({ propertyId }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED', data: { permission: 'pms.service.work' } });
    await expect(clientAs(newOrg()).serviceOrder.inHouse({ propertyId })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      data: { record: 'property' },
    });
  });
});
