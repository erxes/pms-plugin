import { describe, expect, it } from 'vite-plus/test';
import { inOrder } from '#/lib/sequence.ts';
import { clientAs, newOrg } from '#/test/helpers.ts';

describe('the room list order', () => {
  it('lists rooms by building, floor and number, reading numbers as numbers', async () => {
    const client = clientAs(newOrg());

    const property = await client.property.create({
      code: 'ORD',
      name: 'Order Hotel',
      timezone: 'UTC',
      currency: 'MNT',
    });

    const roomType = await client.roomType.create({
      propertyId: property.id,
      code: 'STD',
      name: 'Standard',
    });

    const places = [
      { number: '1001', floor: '10' },
      { number: '201', floor: '2' },
      { number: '90', floor: '1' },
      { number: '110', floor: '1' },
      { number: 'A2', floor: '2', building: 'B' },
      { number: '9', floor: '1' },
      { number: '1', floor: '1', building: 'B' },
    ];

    await inOrder(places, (place) =>
      client.room.create({ propertyId: property.id, roomTypeId: roomType.id, ...place }),
    );

    const order = ['9', '90', '110', '201', '1001', '1', 'A2'];
    const all = await client.room.list({ propertyId: property.id });

    expect(all.items.map((room) => room.number)).toEqual(order);

    const pages = async (cursor?: string): Promise<string[]> => {
      const page = await client.room.list({ propertyId: property.id, limit: 2, cursor });
      const numbers = page.items.map((room) => room.number);

      return page.nextCursor ? [...numbers, ...(await pages(page.nextCursor))] : numbers;
    };

    const paged = await pages();

    expect(paged).toEqual(order);
  });
});
