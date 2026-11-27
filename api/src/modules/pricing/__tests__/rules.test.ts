import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';

describe('property pricing rules', () => {
  it('manages a draft in its own property and organisation with rate management permission', async () => {
    const orgId = newOrg();
    const client = clientAs(orgId);
    const viewer = clientAs(orgId, [PERMISSIONS.view]);
    const manager = clientAs(orgId, [PERMISSIONS.rateManage]);
    const other = clientAs(newOrg());
    const { property } = await hotel(client);
    const propertyId = property.id;

    const input = {
      propertyId,
      name: 'Weekend dining',
      kind: 'restaurant' as const,
      settings: { method: 'percent' as const, value: 10 },
    };

    await expect(viewer.pricingRule.create(input)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    const rule = await client.pricingRule.create(input);
    expect(rule).toMatchObject({ status: 'draft', currency: 'MNT', settings: { quantity: 1 } });
    expect(await manager.pricingRule.list({ propertyId })).toMatchObject({
      items: [{ id: rule.id }],
    });
    expect(await other.pricingRule.list({ propertyId })).toMatchObject({ items: [] });
    await expect(other.pricingRule.get({ id: rule.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(other.pricingRule.remove({ id: rule.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      manager.pricingRule.update({ id: rule.id, status: 'active' }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await client.pricingRule.update({ id: rule.id, status: 'active' });
    expect(await manager.pricingRule.get({ id: rule.id })).toMatchObject({ status: 'active' });
    await client.pricingRule.update({ id: rule.id, status: 'archived' });
    await client.pricingRule.remove({ id: rule.id });
    expect(await client.pricingRule.list({ propertyId })).toMatchObject({ items: [] });
  });
});
