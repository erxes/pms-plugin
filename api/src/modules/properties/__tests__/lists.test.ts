import { describe, expect, it } from 'vite-plus/test';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';

const filter = (rules: { path: string; op: string; value?: unknown }[], match = 'all') =>
  JSON.stringify({ match, rules });

const translated = (name: string) => ({ name, translations: { en: { name: `Guest ${name}` } } });

describe('lists the filter bar narrows', () => {
  it('pages the property, room, room-type and rate-plan records by cursor', async () => {
    const client = clientAs(newOrg());
    const first = await hotel(client);
    const second = await hotel(client);

    const lists = [
      { list: client.property.list, expected: second.property.id, total: 2 },
      { list: client.roomType.list, expected: second.roomType.id, total: 2 },
      { list: client.ratePlan.list, expected: second.plan.id, total: 2 },
      { list: client.room.list, expected: second.rooms.at(-1)?.id, total: 4 },
    ];

    for (const { list, expected, total } of lists) {
      const page = await list({ limit: 1 });

      expect(page.items.map(({ id }) => id)).toEqual([expected]);
      expect(page.nextCursor).toBe(expected);
      expect(page.totalCount).toBe(total);

      const next = await list({ cursor: page.nextCursor ?? '', limit: 20 });

      expect(next.items).not.toContainEqual(page.items[0]);
      expect(next.items.length).toBeGreaterThan(0);
      expect(next.nextCursor).toBeNull();
      expect(next).not.toHaveProperty('totalCount');
      await expect(list({})).resolves.not.toHaveProperty('totalCount');
    }

    await expect(
      client.room.list({ limit: 1, propertyId: first.property.id }),
    ).resolves.toMatchObject({ totalCount: 2 });

    await expect(
      clientAs(newOrg()).property.list({ limit: 1, cursor: first.property.id }),
    ).resolves.toMatchObject({ items: [], nextCursor: null });
  });

  it('keeps translated records in display order and reads the remaining page with only its cursor', async () => {
    const client = clientAs(newOrg());

    for (const name of ['Alpine', 'Valley', 'Forest']) {
      const property = await client.property.create({
        code: name,
        timezone: 'UTC',
        currency: 'MNT',
        ...translated(name),
      });

      await client.roomType.create({ propertyId: property.id, code: 'STD', ...translated(name) });
    }

    for (const list of [client.property.list, client.roomType.list]) {
      const display = await list({});

      expect(display.items).toMatchObject([
        translated('Alpine'),
        translated('Forest'),
        translated('Valley'),
      ]);
      expect(display).not.toHaveProperty('nextCursor');

      const first = await list({ limit: 1 });

      expect(first.items).toMatchObject([translated('Forest')]);
      expect(first.nextCursor).toBe(first.items[0]?.id);

      const remaining = await list({ cursor: first.nextCursor ?? '' });

      expect(remaining).toMatchObject({
        items: [translated('Valley'), translated('Alpine')],
        nextCursor: null,
      });
    }
  });

  it('finds properties by search and by the conditions picked', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);

    const camp = await client.property.create({
      code: 'CAMP',
      name: 'Steppe Camp',
      type: 'camp',
      city: 'Kharkhorin',
      timezone: 'UTC',
      currency: 'USD',
    });

    await client.property.setArchived({ id: place.property.id, archived: true });

    const names = async (input: Parameters<typeof client.property.list>[0]) =>
      (await client.property.list(input)).items.map((property) => property.name);

    await expect(names({})).resolves.toEqual(['Steppe Camp', 'Test Hotel']);
    await expect(names({ search: 'khark' })).resolves.toEqual(['Steppe Camp']);
    await expect(
      names({ filter: filter([{ path: 'subject.status', op: 'in', value: ['archived'] }]) }),
    ).resolves.toEqual(['Test Hotel']);
    await expect(
      names({
        filter: filter([
          { path: 'subject.type', op: 'eq', value: 'camp' },
          { path: 'subject.currency', op: 'eq', value: 'usd' },
        ]),
      }),
    ).resolves.toEqual(['Steppe Camp']);
    await expect(
      names({
        filter: filter(
          [
            { path: 'subject.city', op: 'contains', value: 'nowhere' },
            { path: 'subject.name', op: 'starts_with', value: 'test' },
          ],
          'any',
        ),
      }),
    ).resolves.toEqual(['Test Hotel']);
    expect(camp.status).toBe('active');
  });

  it('refuses a condition on something the list has no field for', async () => {
    const client = clientAs(newOrg());

    await expect(
      client.property.list({
        filter: filter([{ path: 'subject.orgId', op: 'eq', value: 'x' }]),
      }),
    ).rejects.toMatchObject({ code: 'INVALID_FILTER', status: 400 });
    await expect(
      client.property.list({
        filter: filter([{ path: 'subject.name', op: 'gt', value: 'a' }]),
      }),
    ).rejects.toMatchObject({ code: 'INVALID_FILTER', status: 400 });
    await expect(client.property.list({ filter: '{not json' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('lists room types of every property, or of the one picked', async () => {
    const client = clientAs(newOrg());
    const first = await hotel(client);
    const second = await hotel(client);

    await client.roomType.create({
      propertyId: second.property.id,
      code: 'FAM',
      name: 'Family',
      maxOccupancy: 5,
      maxAdults: 4,
    });

    const all = await client.roomType.list({});

    expect(all.items.map((type) => type.name).toSorted()).toEqual([
      'Family',
      'Standard',
      'Standard',
    ]);
    expect(new Set(all.items.map((type) => type.propertyName))).toEqual(new Set(['Test Hotel']));

    const picked = await client.roomType.list({
      filter: filter([
        { path: 'subject.propertyId', op: 'in', value: [second.property.id] },
        { path: 'subject.maxOccupancy', op: 'gte', value: 4 },
      ]),
    });

    expect(picked.items.map((type) => type.name)).toEqual(['Family']);
    await expect(client.roomType.get({ id: first.roomType.id })).resolves.toMatchObject({
      name: 'Standard',
      propertyId: first.property.id,
    });
  });
});
