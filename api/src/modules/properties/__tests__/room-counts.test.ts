import { describe, expect, it } from 'vite-plus/test';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';

describe('room counts', () => {
  it('counts every room and the ones for sale the same way per property and per room type', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 3);

    const suite = await client.roomType.create({
      propertyId: place.property.id,
      code: 'STE',
      name: 'Suite',
    });

    await client.room.create({
      propertyId: place.property.id,
      roomTypeId: suite.id,
      number: '201',
    });
    await client.room.update({ id: place.rooms[0]?.id ?? '', sellable: false });

    const { items: types } = await client.roomType.list({ propertyId: place.property.id });

    expect(types.map(({ name, rooms, sellableRooms }) => ({ name, rooms, sellableRooms }))).toEqual(
      [
        { name: 'Standard', rooms: 3, sellableRooms: 2 },
        { name: 'Suite', rooms: 1, sellableRooms: 1 },
      ],
    );

    const { items: properties } = await client.property.list({});

    expect(properties).toMatchObject([{ id: place.property.id, rooms: 4, sellableRooms: 3 }]);
  });
});
