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
    expect(property.policy.values).toEqual({
      holdMinutes: 45,
      checkInTime: '15:00',
      checkOutTime: '12:00',
      taxPercent: 0,
      taxIncluded: true,
      requireInspection: false,
    });
    expect(Object.values(property.policy.sources)).toEqual(Array(6).fill('workspace'));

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
});
