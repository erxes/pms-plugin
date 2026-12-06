import { expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { clientAs, newOrg } from '#/test/helpers.ts';

const numbers = (start: number, count: number) =>
  Array.from({ length: count }, (_, i) => String(start + i));

it('opens 200 rooms under three types with their own prices and rolls back a conflicting batch', async () => {
  const org = newOrg();
  const client = clientAs(org);

  const property = await client.property.create({
    code: 'H',
    name: 'Hotel',
    timezone: 'UTC',
    currency: 'MNT',
  });

  const propertyId = property.id;

  const types = [
    { code: 'STD', name: 'Standard', rooms: numbers(101, 100), price: 18000000 },
    { code: 'DLX', name: 'Deluxe', rooms: numbers(201, 70), price: 24000000 },
    { code: 'STE', name: 'Suite', rooms: numbers(301, 30), price: 32000000 },
  ];

  await expect(client.roomType.createMany({ propertyId, roomTypes: types })).resolves.toEqual({
    count: 3,
  });
  const listing = (await client.roomType.list({ propertyId })).items;
  const [plan] = (await client.ratePlan.list({ propertyId })).items;
  const rates = (await client.rate.list({ ratePlanId: plan?.id ?? '' })).items;

  for (const draft of types) {
    const type = listing.find((item) => item.code === draft.code);
    expect(type?.rooms).toBe(draft.rooms.length);
    expect(rates).toContainEqual(
      expect.objectContaining({ roomTypeId: type?.id, amount: draft.price }),
    );
  }

  await expect(
    client.roomType.createMany({
      propertyId,
      roomTypes: [
        { code: 'NEW', name: 'New', rooms: ['401'], price: 100 },
        { code: 'TAKEN', name: 'Taken', rooms: ['101'] },
      ],
    }),
  ).rejects.toMatchObject({ code: 'BATCH_TAKEN' });
  expect((await client.roomType.list({ propertyId })).items).toHaveLength(3);
  expect((await client.rate.list({ ratePlanId: plan?.id ?? '' })).items).toHaveLength(3);
  await expect(clientAs(newOrg()).roomType.list({ propertyId })).rejects.toMatchObject({
    code: 'NOT_FOUND',
    data: { record: 'property' },
  });
});

it('checks the rooms and prices of every type in a mixed batch and permits unpriced rooms', async () => {
  const org = newOrg();
  const owner = clientAs(org);
  const manager = clientAs(org, [PERMISSIONS.propertyManage]);
  const roomManager = clientAs(org, [PERMISSIONS.propertyManage, PERMISSIONS.roomManage]);

  const { id: propertyId } = await owner.property.create({
    code: 'H',
    name: 'Hotel',
    timezone: 'UTC',
    currency: 'MNT',
  });

  const suite = { code: 'STE', name: 'Suite' };
  const standard = { code: 'STD', name: 'Standard', rooms: ['101'] };

  await expect(
    manager.roomType.createMany({ propertyId, roomTypes: [suite, standard] }),
  ).rejects.toMatchObject({
    code: 'NOT_ALLOWED',
    data: { permission: PERMISSIONS.roomManage },
    message: `You need the ${PERMISSIONS.roomManage} permission to add rooms`,
  });
  await expect(
    roomManager.roomType.createMany({ propertyId, roomTypes: [standard, { ...suite, price: 0 }] }),
  ).rejects.toMatchObject({
    code: 'NOT_ALLOWED',
    data: { permission: PERMISSIONS.rateManage },
    message: `You need the ${PERMISSIONS.rateManage} permission to set a price`,
  });
  expect((await owner.roomType.list({ propertyId })).items).toEqual([]);
  await expect(
    roomManager.roomType.createMany({ propertyId, roomTypes: [suite, standard] }),
  ).resolves.toEqual({ count: 2 });
  expect((await owner.roomType.list({ propertyId })).items).toMatchObject([
    { code: 'STD', rooms: 1 },
    { code: 'STE', rooms: 0 },
  ]);
  expect((await owner.ratePlan.list({ propertyId })).items).toEqual([]);
});
