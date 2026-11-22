import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { coreProducts } from '#/test/fake-core.ts';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';

describe('room setup in bulk', () => {
  it('creates rooms with shared attributes and keeps the whole batch out on a number conflict', async () => {
    const client = clientAs(newOrg());
    const { property, roomType } = await hotel(client);
    const place = { propertyId: property.id, roomTypeId: roomType.id };

    await expect(
      client.room.createMany({ ...place, numbers: ['010', '011', 'A-12'], floor: '1' }),
    ).resolves.toEqual({ count: 3 });

    const added = (await client.room.list({ ...place, search: '1' })).items;

    expect(added.find(({ number }) => number === '010')).toMatchObject({
      floor: '1',
      state: 'vacant_clean',
      sellable: true,
    });
    await expect(
      client.room.createMany({ ...place, numbers: ['303', 'a-12'] }),
    ).rejects.toMatchObject({ code: 'BATCH_TAKEN', data: { value: 'a-12' } });
    await expect(
      client.room.createMany({ ...place, numbers: ['A-13', 'a-13'] }),
    ).rejects.toMatchObject({ code: 'BATCH_TAKEN', data: { value: 'a-13' } });
    await expect(client.room.list({ ...place, search: '303' })).resolves.toMatchObject({
      items: [],
    });
  });

  it('checks permissions and the property of the room type before creating rooms', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { property, roomType } = await hotel(client, 0);
    const other = await hotel(client, 0);
    const input = { propertyId: property.id, roomTypeId: roomType.id, numbers: ['101'] };
    const viewer = clientAs(org, [PERMISSIONS.view]);

    await expect(viewer.room.createMany(input)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(clientAs(newOrg()).room.createMany(input)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      client.room.createMany({ ...input, roomTypeId: other.roomType.id }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY' });
    await expect(client.room.list({ propertyId: property.id })).resolves.toMatchObject({
      items: [],
    });
  });
});

describe('room types in bulk', () => {
  it('creates distinct room types with night products and refuses an invalid or conflicting batch', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { property } = await hotel(client, 0);
    const propertyId = property.id;
    const family = { name: 'Family room', code: 'FR', maxOccupancy: 4, maxChildren: 2 };
    const suite = { name: 'Suite', code: 'ST' };

    await expect(
      client.roomType.createMany({ propertyId, roomTypes: [family, suite] }),
    ).resolves.toEqual({
      count: 2,
    });
    const { items } = await client.roomType.list({ propertyId });
    const saved = items.find(({ code }) => code === family.code);

    expect(saved).toMatchObject({ maxOccupancy: 4, maxChildren: 2 });
    expect(coreProducts(org).find(({ id }) => id === saved?.productId)).toMatchObject({
      name: family.name,
      unit: 'night',
    });

    const newType = { name: 'Double', code: 'DBL' };

    const attempts = [
      { roomTypes: [newType, { ...family, code: 'fr' }], code: 'BATCH_TAKEN' },
      { roomTypes: [newType, { ...suite, code: 'dbl' }], code: 'BATCH_TAKEN' },
      {
        roomTypes: [newType, { ...suite, code: 'MIN', maxOccupancy: 1 }],
        code: 'OCCUPANCY_LIMITS',
      },
    ];

    await Promise.all(
      attempts.map(({ roomTypes, code }) =>
        expect(client.roomType.createMany({ propertyId, roomTypes })).rejects.toMatchObject({
          code,
        }),
      ),
    );
    await expect(client.roomType.list({ propertyId })).resolves.toEqual({ items });
    expect(coreProducts(org).filter(({ archivedAt }) => !archivedAt)).toHaveLength(3);
  });

  it('checks access and rolls back room types and their products when two batches share a code', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { property } = await hotel(client, 0);
    const shared = { code: 'STE', name: 'Suite' };

    const batch = {
      propertyId: property.id,
      roomTypes: [{ code: 'WINGA', name: 'Wing A' }, shared],
    };

    await expect(
      clientAs(org, [PERMISSIONS.roomManage]).roomType.createMany(batch),
    ).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
    await expect(clientAs(newOrg()).roomType.createMany(batch)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    const results = await Promise.allSettled([
      client.roomType.createMany(batch),
      client.roomType.createMany({
        ...batch,
        roomTypes: [{ code: 'WINGB', name: 'Wing B' }, shared],
      }),
    ]);

    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);

    const rejected = results.find(({ status }) => status === 'rejected');
    const reason: unknown = rejected?.status === 'rejected' ? rejected.reason : undefined;

    expect(reason).toMatchObject({ code: 'BATCH_TAKEN' });

    const { items } = await client.roomType.list({ propertyId: property.id });
    const live = coreProducts(org).filter(({ archivedAt }) => !archivedAt);

    expect(items).toHaveLength(3);
    expect(new Set(live.map(({ id }) => id))).toEqual(
      new Set(items.map(({ productId }) => productId)),
    );
  });
});
