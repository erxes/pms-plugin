import { describe, expect, it } from 'vite-plus/test';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';

describe('settings usage', () => {
  it('names the properties that set their own value and the next numbers', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);

    await client.property.update({
      id: place.property.id,
      checkInTime: '15:00',
      requireInspection: true,
    });

    const usage = await client.settings.usage();

    expect(usage.overrides.checkInTime).toEqual([
      { id: place.property.id, name: place.property.name },
    ]);
    expect(usage.overrides.requireInspection).toEqual([
      { id: place.property.id, name: place.property.name },
    ]);
    expect(usage.overrides.taxPercent).toEqual([]);
    expect(usage.next).toEqual({ reservation: 1, folio: 1, maintenance: 1, check: 1 });

    await client.maintenance.create({
      propertyId: place.property.id,
      category: 'plumbing',
      description: 'The shower leaks',
    });

    await expect(client.settings.usage()).resolves.toMatchObject({ next: { maintenance: 2 } });
    await expect(clientAs(newOrg()).settings.usage()).resolves.toMatchObject({
      overrides: { checkInTime: [] },
    });
    await expect(clientAs(org, []).settings.usage()).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });
});
