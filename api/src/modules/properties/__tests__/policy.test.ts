import { describe, expect, it } from 'vite-plus/test';
import { clientAs, newOrg } from '#/test/helpers.ts';

const newProperty = (client: ReturnType<typeof clientAs>, code: string) =>
  client.property.create({ code, name: code, timezone: 'UTC', currency: 'MNT' });

describe("a property's policy", () => {
  it("shows the property's own value as set for the property", async () => {
    const client = clientAs(newOrg());

    await client.settings.update({ holdMinutes: 30 });
    const { id } = await newProperty(client, 'OWN');

    await client.property.update({ id, holdMinutes: 20, requireInspection: true });

    const property = await client.property.get({ id });

    expect(property.holdMinutes).toBe(20);
    expect(property.policy.values).toMatchObject({ holdMinutes: 20, requireInspection: true });
    expect(property.policy.sources).toMatchObject({
      holdMinutes: 'property',
      requireInspection: 'property',
      checkInTime: 'workspace',
    });
  });

  it('follows the workspace default when the property sets nothing, and again once cleared', async () => {
    const client = clientAs(newOrg());

    await client.settings.update({ holdMinutes: 45, checkInTime: '15:00' });
    const { id } = await newProperty(client, 'INHERIT');

    const property = await client.property.get({ id });

    expect(property.holdMinutes).toBeNull();
    expect(property.policy.values).toMatchObject({
      holdMinutes: 45,
      checkInTime: '15:00',
      checkOutTime: '12:00',
      taxPercent: 0,
      taxIncluded: true,
      requireInspection: false,
    });
    expect(new Set(Object.values(property.policy.sources))).toEqual(new Set(['workspace']));

    await client.property.update({ id, holdMinutes: 10 });
    const cleared = await client.property.update({ id, holdMinutes: null });

    expect(cleared.policy.values.holdMinutes).toBe(45);
    expect(cleared.policy.sources.holdMinutes).toBe('workspace');
  });

  it('lists each property with its policy', async () => {
    const client = clientAs(newOrg());
    const { id } = await newProperty(client, 'LISTED');

    await client.property.update({ id, taxPercent: 10 });

    const { items } = await client.property.list({});

    expect(items.map((item) => item.id)).toEqual([id]);
    expect(items[0]?.policy.values.taxPercent).toBe(10);
    expect(items[0]?.policy.sources).toMatchObject({
      taxPercent: 'property',
      taxIncluded: 'workspace',
    });
  });

  it('keeps explicit empty guest details and disabled auto no-show for one property', async () => {
    const client = clientAs(newOrg());
    await client.settings.update({
      dayClosesAt: '04:00',
      autoNoShow: true,
      requiredGuestDetails: ['phone'],
    });
    const own = await newProperty(client, 'OWN');
    const inherited = await newProperty(client, 'OTHER');

    await client.property.update({
      id: own.id,
      dayClosesAt: '06:00',
      autoNoShow: false,
      requiredGuestDetails: [],
    });

    await expect(client.property.get({ id: own.id })).resolves.toMatchObject({
      policy: {
        values: { dayClosesAt: '06:00', autoNoShow: false, requiredGuestDetails: [] },
        sources: {
          dayClosesAt: 'property',
          autoNoShow: 'property',
          requiredGuestDetails: 'property',
        },
      },
    });
    await expect(client.property.get({ id: inherited.id })).resolves.toMatchObject({
      policy: {
        values: { dayClosesAt: '04:00', autoNoShow: true, requiredGuestDetails: ['phone'] },
      },
    });
  });

  it('applies property prefixes to repairs and restaurant checks using the shared counters', async () => {
    const client = clientAs(newOrg());
    const first = await newProperty(client, 'NORTH');
    const second = await newProperty(client, 'SOUTH');

    await client.property.update({ id: first.id, maintenancePrefix: 'NM', checkPrefix: 'NC' });
    await client.property.update({ id: second.id, maintenancePrefix: 'SM', checkPrefix: 'SC' });

    const north = await client.outlet.create({ propertyId: first.id, name: 'North' });
    const south = await client.outlet.create({ propertyId: second.id, name: 'South' });

    await expect(
      client.maintenance.create({ propertyId: first.id, description: 'Repair' }),
    ).resolves.toMatchObject({ number: 'NM-000001' });
    await expect(
      client.maintenance.create({ propertyId: second.id, description: 'Repair' }),
    ).resolves.toMatchObject({ number: 'SM-000002' });
    await expect(client.check.open({ outletId: north.id })).resolves.toMatchObject({
      number: 'NC-000001',
    });
    await expect(client.check.open({ outletId: south.id })).resolves.toMatchObject({
      number: 'SC-000002',
    });
  });
});
