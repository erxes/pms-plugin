import { describe, expect, it } from 'vite-plus/test';
import { setCoreDown } from '#/test/fake-core.ts';
import { clientAs, eventsOf, hotel, newOrg } from '#/test/helpers.ts';

const translations = { mn: { name: 'Гэр' } };

describe('property and room type translations', () => {
  it('records translation edits on each record’s timeline', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { property, roomType } = await hotel(client, 0);

    await client.property.update({ id: property.id, translations });
    await client.roomType.update({ id: roomType.id, translations });

    expect(await eventsOf(org)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'pms.property.changed',
          entity_id: property.id,
          summary: 'Test Hotel was changed',
          payload: { propertyId: property.id, changed: ['translations'] },
        }),
        expect.objectContaining({
          type: 'pms.room_type.changed',
          entity_id: roomType.id,
          summary: 'Standard was changed',
          payload: { roomTypeId: roomType.id, changed: ['translations'] },
        }),
      ]),
    );
  });

  it('can edit the translation while the room product is offline', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { roomType } = await hotel(client, 0);
    const { id, name } = roomType;
    const description = 'One double bed';
    await client.roomType.update({ id, description });
    setCoreDown(org, true);

    await client.roomType.update({ id, name, description, translations });
    await expect(
      client.roomType.update({ id, description: 'Two double beds', translations: {} }),
    ).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    await expect(client.roomType.get({ id })).resolves.toMatchObject({
      name,
      description,
      translations,
    });
  });

  it('keeps the translation when a room type edit would exceed either occupancy limit', async () => {
    const client = clientAs(newOrg());
    const { roomType } = await hotel(client, 0);
    const { id } = roomType;
    await client.roomType.update({
      id,
      translations,
      baseOccupancy: 2,
      maxAdults: 2,
      maxOccupancy: 2,
    });

    for (const invalid of [{ baseOccupancy: 3 }, { maxAdults: 3 }]) {
      await expect(
        client.roomType.update({ id, ...invalid, translations: {} }),
      ).rejects.toMatchObject({
        code: 'OCCUPANCY_LIMITS',
      });
    }

    await expect(client.roomType.get({ id })).resolves.toMatchObject({
      baseOccupancy: 2,
      maxAdults: 2,
      maxOccupancy: 2,
      translations,
    });
  });

  it('identifies a duplicate code and preserves the saved text on both records', async () => {
    const client = clientAs(newOrg());
    const { property, roomType } = await hotel(client, 0);

    const other = await client.property.create({
      code: 'LODGE',
      name: 'The Lodge',
      timezone: 'UTC',
      currency: 'MNT',
      translations,
    });

    const suite = await client.roomType.create({
      propertyId: property.id,
      code: 'STE',
      name: 'Suite',
      translations,
    });

    await expect(
      client.property.update({ id: other.id, code: property.code, translations: {} }),
    ).rejects.toMatchObject({
      code: 'TAKEN',
      message: `Another property has the code ${property.code}`,
      data: { field: 'code' },
    });
    await expect(
      client.roomType.update({ id: suite.id, code: roomType.code, translations: {} }),
    ).rejects.toMatchObject({
      code: 'TAKEN',
      message: `Another room type has the code ${roomType.code}`,
      data: { field: 'code' },
    });
    await expect(client.property.get({ id: other.id })).resolves.toMatchObject({
      code: 'LODGE',
      translations,
    });
    await expect(client.roomType.get({ id: suite.id })).resolves.toMatchObject({
      code: 'STE',
      translations,
    });
  });
});
