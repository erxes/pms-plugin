import { describe, expect, it } from 'vite-plus/test';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';

describe('cash shifts setting', () => {
  it('is off by default and saves per property', async () => {
    const client = clientAs(newOrg());
    const first = await hotel(client);
    const second = await hotel(client);

    expect(await client.settings.get({ propertyId: first.property.id })).toMatchObject({
      cashShifts: false,
    });

    await client.settings.update({ propertyId: first.property.id, cashShifts: true });

    expect(await client.settings.get({ propertyId: first.property.id })).toMatchObject({
      cashShifts: true,
    });
    expect(await client.settings.get({ propertyId: second.property.id })).toMatchObject({
      cashShifts: false,
    });
  });
});
