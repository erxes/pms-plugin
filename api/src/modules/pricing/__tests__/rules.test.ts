import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { auditEntriesOf, clientAs, hotel, newOrg } from '#/test/helpers.ts';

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
    await expect(other.pricingRule.list({ propertyId })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      data: { record: 'property' },
    });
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

it('keeps an audit trail for the owning property as the manager edits and removes a draft', async () => {
  const orgId = newOrg();
  const client = clientAs(orgId);
  const { property } = await hotel(client);
  const manager = clientAs(orgId, [PERMISSIONS.rateManage]).pricingRule;

  const created = await manager.create({
    kind: 'service',
    name: 'Autumn offer',
    propertyId: property.id,
    settings: { method: 'percent', value: 19.5 },
  });

  const updated = await manager.update({
    id: created.id,
    name: 'Winter offer',
    kind: 'restaurant',
    settings: { method: 'amount', value: 800, quantity: 3 },
  });

  expect(updated).toMatchObject({
    propertyId: property.id,
    name: 'Winter offer',
    kind: 'restaurant',
    status: 'draft',
    settings: { method: 'amount', value: 800, quantity: 3 },
  });
  expect(await manager.remove({ id: created.id })).toEqual({ id: created.id });
  await expect(manager.get({ id: created.id })).rejects.toMatchObject({
    code: 'NOT_FOUND',
    data: { record: 'price' },
  });

  const history = (await auditEntriesOf(orgId)).filter(
    (entry) => entry.targetId === property.id && entry.action.startsWith('pms.pricing_rule.'),
  );

  const audit = (action: string, rule: typeof created) => ({
    action,
    targetType: 'property',
    targetId: property.id,
    changes: { pricingRuleId: rule.id, kind: rule.kind, status: 'draft', settings: rule.settings },
  });

  expect(history).toEqual([
    audit('pms.pricing_rule.created', created),
    audit('pms.pricing_rule.updated', updated),
    audit('pms.pricing_rule.removed', updated),
  ]);
});

it('explains why a restaurant category cannot be assigned to a room or service', async () => {
  const orgId = newOrg();
  const client = clientAs(orgId);
  const { property } = await hotel(client);
  const settings = { categoryId: 'lunch', method: 'amount' as const, value: 500 };
  const input = { propertyId: property.id, name: 'Lunch', settings };
  const refusal = /categor.*restaurant/i;
  await expect(client.pricingRule.create({ ...input, kind: 'room' })).rejects.toThrow(refusal);
  const rule = await client.pricingRule.create({ ...input, kind: 'restaurant' });
  await expect(client.pricingRule.update({ id: rule.id, kind: 'service' })).rejects.toThrow(
    refusal,
  );
  expect(await client.pricingRule.get({ id: rule.id })).toMatchObject({
    kind: 'restaurant',
    settings,
  });
  await expect(
    client.pricingRule.update({
      id: rule.id,
      settings: { ...settings, windows: [{ start: null, end: '12:00' }] },
    }),
  ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  const manage = clientAs(orgId, [PERMISSIONS.rateManage]).pricingRule;
  const deniedPublication = manage.update({ id: rule.id, status: 'active' });
  await expect(deniedPublication).rejects.toThrow(/publish.*pricing rule/i);
  await expect(deniedPublication).rejects.toMatchObject({
    code: 'NOT_ALLOWED',
    data: { permission: PERMISSIONS.ratePublish },
  });
  await client.pricingRule.update({ id: rule.id, status: 'active' });
  const deniedRemoval = manage.remove({ id: rule.id });
  await expect(deniedRemoval).rejects.toThrow(/remove.*pricing rule/i);
  await expect(deniedRemoval).rejects.toMatchObject({
    code: 'NOT_ALLOWED',
    data: { permission: PERMISSIONS.ratePublish },
  });
});
