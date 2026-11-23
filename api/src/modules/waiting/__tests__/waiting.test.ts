import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { addProduct } from '#/test/fake-core.ts';
import { clientAs, daysFromNow, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

describe('what waits for staff', () => {
  it('counts the desk’s arrivals and departures, open cleaning, faults and service orders', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 3);
    const input = { propertyId: place.property.id };

    await expect(client.waiting.counts(input)).resolves.toEqual({
      frontDesk: 0,
      housekeeping: 0,
      maintenance: 0,
      serviceOrders: 0,
    });

    const booked = (roomIndex: number, from: number, to: number) =>
      client.reservation.create({
        ...stayOf(place, from, to),
        roomId: place.rooms[roomIndex]?.id,
        guests: [guest],
        confirm: true,
      });

    const arriving = await booked(0, 0, 2);
    await booked(1, 1, 2);

    const done = await client.housekeeping.create({ roomId: place.rooms[2]?.id ?? '' });
    await client.housekeeping.create({ roomId: place.rooms[1]?.id ?? '' });
    await client.housekeeping.complete({ id: done.id });

    await client.maintenance.create({
      propertyId: place.property.id,
      description: 'Fix the lift',
      plannedStart: daysFromNow(3),
      plannedEnd: daysFromNow(4),
    });

    const product = await addProduct(org, {
      name: 'Massage',
      kind: 'service',
      price: 8_000_000,
      currency: 'MNT',
    });

    const massage = await client.service.create({
      propertyId: place.property.id,
      productId: product.id,
    });

    await client.stay.checkIn({ reservationId: arriving.id });
    await client.serviceOrder.create({ reservationId: arriving.id, serviceId: massage.id });

    // Checked in, the guest leaves the desk's count until their last night is over.
    await expect(client.waiting.counts(input)).resolves.toEqual({
      frontDesk: 0,
      housekeeping: 1,
      maintenance: 1,
      serviceOrders: 1,
    });

    await booked(2, 0, 1);

    await expect(client.waiting.counts(input)).resolves.toMatchObject({ frontDesk: 1 });
  });

  it('leaves out what the member may not see and another organisation’s property', async () => {
    const org = newOrg();
    const place = await hotel(clientAs(org));
    const input = { propertyId: place.property.id };

    await expect(
      clientAs(org, [PERMISSIONS.view, PERMISSIONS.housekeepingView]).waiting.counts(input),
    ).resolves.toEqual({
      frontDesk: null,
      housekeeping: 0,
      maintenance: null,
      serviceOrders: null,
    });

    await expect(clientAs(newOrg()).waiting.counts(input)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('refuses a member without access to properties', async () => {
    const org = newOrg();
    const place = await hotel(clientAs(org));

    await expect(
      clientAs(org, [PERMISSIONS.housekeepingView]).waiting.counts({
        propertyId: place.property.id,
      }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });
});
