import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { coreProducts } from '#/test/fake-core.ts';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';

describe('room type with its rooms and price', () => {
  it('adds the rooms and prices them in one plan the next room type shares', async () => {
    const client = clientAs(newOrg());

    const property = await client.property.create({
      code: 'QS',
      name: 'Quick',
      timezone: 'UTC',
      currency: 'MNT',
    });

    const deluxe = await client.roomType.create({
      propertyId: property.id,
      code: 'DLX',
      name: 'Deluxe',
      rooms: ['201', '202', '203'],
      price: 180_000_00,
    });

    const { items: rooms } = await client.room.list({
      propertyId: property.id,
      roomTypeId: deluxe.id,
    });

    expect(rooms.map(({ number }) => number).toSorted()).toEqual(['201', '202', '203']);

    const { items: plans } = await client.ratePlan.list({ propertyId: property.id });

    expect(plans).toMatchObject([{ code: 'STD', name: 'Standard', status: 'active', rates: 1 }]);

    const suite = await client.roomType.create({
      propertyId: property.id,
      code: 'STE',
      name: 'Suite',
      price: 300_000_00,
    });

    const [plan] = plans;
    const { items: prices } = await client.rate.list({ ratePlanId: plan?.id ?? '' });

    expect(prices).toHaveLength(2);
    expect(prices).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          roomTypeId: deluxe.id,
          amount: 180_000_00,
          dateFrom: null,
          daysOfWeek: null,
        }),
        expect.objectContaining({ roomTypeId: suite.id, amount: 300_000_00 }),
      ]),
    );
    expect(await client.room.list({ propertyId: property.id, roomTypeId: suite.id })).toMatchObject(
      { items: [] },
    );
  });

  it('prices in the active plan, adds nothing when a room number is taken, and asks for access', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { property, plan } = await hotel(client, 0);
    const products = coreProducts(org).length;

    await client.ratePlan.create({ propertyId: property.id, code: 'NEW', name: 'Draft' });

    await client.roomType.create({ propertyId: property.id, code: 'A', name: 'A', rooms: ['101'] });

    await expect(
      client.roomType.create({
        propertyId: property.id,
        code: 'B',
        name: 'B',
        rooms: ['102', '101'],
        price: 100_00,
      }),
    ).rejects.toMatchObject({ code: 'BATCH_TAKEN', data: { value: '101' } });

    const { items: types } = await client.roomType.list({ propertyId: property.id });

    expect(types.map(({ code }) => code).toSorted()).toEqual(['A', 'STD']);
    expect(coreProducts(org).filter(({ archivedAt }) => !archivedAt)).toHaveLength(products + 1);
    expect(await client.rate.list({ ratePlanId: plan.id })).toMatchObject({
      items: [{ roomTypeId: types.find(({ code }) => code === 'STD')?.id }],
    });

    const garden = await client.roomType.create({
      propertyId: property.id,
      code: 'G',
      name: 'Garden',
      price: 90_000_00,
    });

    expect((await client.rate.list({ ratePlanId: plan.id })).items).toContainEqual(
      expect.objectContaining({ roomTypeId: garden.id, amount: 90_000_00 }),
    );

    const manager = clientAs(org, [PERMISSIONS.view, PERMISSIONS.propertyManage]);
    const draft = { propertyId: property.id, code: 'C', name: 'C' };

    await expect(manager.roomType.create({ ...draft, rooms: ['301'] })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: PERMISSIONS.roomManage },
    });
    await expect(manager.roomType.create({ ...draft, price: 100_00 })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: PERMISSIONS.rateManage },
    });
  });
});
