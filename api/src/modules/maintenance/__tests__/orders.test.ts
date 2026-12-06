import { describe, expect, it } from 'vite-plus/test';
import {
  clientAs,
  type Client,
  daysFromNow,
  eventsOf,
  type Hotel,
  hotel,
  newOrg,
  stayOf,
} from '#/test/helpers.ts';

const freeOn = async (client: Client, place: Hotel, day: number) => {
  const { items } = await client.availability.search({
    propertyId: place.property.id,
    checkIn: daysFromNow(day),
    checkOut: daysFromNow(day + 1),
  });

  return items[0]?.available;
};

const repair = (client: Client, place: Hotel, from: number, to: number) =>
  client.maintenance.create({
    propertyId: place.property.id,
    roomId: place.rooms[0]?.id,
    description: 'Replace the boiler',
    plannedStart: daysFromNow(from),
    plannedEnd: daysFromNow(to),
    outOfOrder: true,
  });

describe('maintenance orders', () => {
  it('moves the room block when the repair is planned for other days', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const order = await repair(client, place, 3, 4);

    expect(await freeOn(client, place, 3)).toBe(0);

    await client.maintenance.update({
      id: order.id,
      plannedStart: daysFromNow(8),
      plannedEnd: daysFromNow(9),
    });

    expect(await freeOn(client, place, 3)).toBe(1);
    expect(await freeOn(client, place, 8)).toBe(0);
    expect(await freeOn(client, place, 9)).toBe(0);
    expect(await freeOn(client, place, 10)).toBe(1);
    expect(
      (await eventsOf(org)).find((event) => event.type === 'pms.maintenance.order_created'),
    ).toMatchObject({
      entity_type: 'pms.maintenance_order',
      entity_id: order.id,
      link: `/pms/maintenance/${order.id}?property=${place.property.id}`,
    });
  });

  it('refuses a plan that ends before it starts, on a change as on a new order', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const order = await repair(client, place, 3, 4);

    await expect(
      client.maintenance.update({ id: order.id, plannedEnd: daysFromNow(2) }),
    ).rejects.toMatchObject({ code: 'ENDS_BEFORE_START' });
    expect(await freeOn(client, place, 3)).toBe(0);
  });

  it('lets a finished repair give the room back, not take it again', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const order = await repair(client, place, 0, 1);

    await client.maintenance.start({ id: order.id });
    await client.maintenance.complete({ id: order.id });
    await client.maintenance.setOutOfOrder({ id: order.id, outOfOrder: false });

    expect(await freeOn(client, place, 0)).toBe(1);
    await expect(
      client.maintenance.setOutOfOrder({ id: order.id, outOfOrder: true }),
    ).rejects.toMatchObject({ code: 'WRONG_STATUS', data: { status: 'completed' } });
  });

  it('takes a room out of order while a booking of its room type is being made', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);

    // Both lock the room type and take a number: in the same order, so neither waits on the other.
    for (let round = 0; round < 10; round += 1) {
      const results = await Promise.allSettled([
        repair(client, place, 200 + round, 200 + round),
        client.reservation.create({ ...stayOf(place, 5, 6), hold: false }),
      ]);

      expect(results).toMatchObject([{ status: 'fulfilled' }, { status: 'fulfilled' }]);
    }
  });
});
