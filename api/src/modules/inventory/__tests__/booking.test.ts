import { describe, expect, it } from 'vite-plus/test';
import { clientAs, daysFromNow, hotel, newOrg, stayOf } from '#/test/helpers.ts';

describe('booking available rooms', () => {
  it('does not count an unsold room type when booking an available one', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);

    await client.roomType.create({
      propertyId: place.property.id,
      code: 'FAM',
      name: 'Family',
    });
    await expect(
      client.reservation.create({ ...stayOf(place, 5, 7), confirm: true }),
    ).resolves.toMatchObject({ roomTypeId: place.roomType.id, status: 'confirmed' });
  });

  it('reports only the booked date when a requested stay is short one night', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);

    await client.reservation.create({ ...stayOf(place, 5, 6), confirm: true });
    await expect(client.reservation.create(stayOf(place, 4, 7))).rejects.toMatchObject({
      code: 'NO_AVAILABILITY',
      message: `No Standard room is free on ${daysFromNow(5)}`,
      data: { nights: [daysFromNow(5)] },
    });
  });

  it('refuses to assign a room taken off sale even if another room is available', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const roomId = place.rooms[0]?.id ?? '';

    await client.room.update({ id: roomId, sellable: false });
    await expect(client.availability.search(stayOf(place, 5, 7))).resolves.toMatchObject({
      items: [{ available: 1 }],
    });
    await expect(
      client.reservation.create({ ...stayOf(place, 5, 7), roomId, confirm: true }),
    ).rejects.toMatchObject({ code: 'ROOM_BLOCKED', message: 'Room 101 is not sold' });
  });
});
