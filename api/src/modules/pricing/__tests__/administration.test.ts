import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { clientAs, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';

const setup = async () => {
  const orgId = newOrg();
  const client = clientAs(orgId);

  const property = await client.property.create({
    code: 'PR',
    name: 'Hotel',
    timezone: 'UTC',
    currency: 'MNT',
  });

  const create = (name: string) =>
    client.pricingRule.create({
      name,
      propertyId: property.id,
      kind: 'room',
      settings: { method: 'fixed', value: 100 },
    });

  return { client, propertyId: property.id, create, orgId };
};

describe('pricing administration', () => {
  it('keeps scoped prices in the original currency until the last rule is removed', async () => {
    const { client, create, propertyId } = await setup();
    const { id } = await create('MNT price');
    await expect(client.property.update({ id: propertyId, currency: 'USD' })).rejects.toMatchObject(
      { code: 'CURRENCY_IN_USE' },
    );
    await client.pricingRule.remove({ id });
    await expect(
      client.property.update({ id: propertyId, currency: 'USD' }),
    ).resolves.toMatchObject({ currency: 'USD' });
  });

  it('lists only the selected property, newest first, with optional search and status filters', async () => {
    const { client, create, propertyId } = await setup();
    await create('Winter price');
    const older = await create('Older summer price');
    const newer = await create('Newer summer price');

    const second = await client.property.create({
      code: 'NEXT',
      name: 'Other',
      timezone: 'UTC',
      currency: 'EUR',
    });

    await client.pricingRule.create({
      name: 'Other summer price',
      propertyId: second.id,
      kind: 'service',
      settings: { method: 'percent', value: 25 },
    });
    const page = await client.pricingRule.list({ propertyId, search: 'summer', limit: 1 });
    expect(page).toMatchObject({ items: [{ id: newer.id }], nextCursor: newer.id });
    expect(
      await client.pricingRule.list({ propertyId, search: 'summer', cursor: newer.id }),
    ).toMatchObject({
      items: [{ id: older.id }],
      nextCursor: null,
    });
    await client.pricingRule.update({ id: older.id, status: 'active' });
    expect(
      await client.pricingRule.list({ propertyId, status: 'active', kind: 'room' }),
    ).toMatchObject({ items: [{ id: older.id }] });
    expect(await client.pricingRule.list({ propertyId, kind: 'restaurant' })).toMatchObject({
      items: [],
    });
  });

  it('requires publish permission for live changes and archive, and checks the settings before saving', async () => {
    const { client, create, propertyId, orgId } = await setup();
    const { id } = await create('Offer');
    const manage = clientAs(orgId, [PERMISSIONS.rateManage]).pricingRule;
    const excluded = clientAs(orgId, [PERMISSIONS.view]).pricingRule;
    await expect(excluded.get({ id })).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(excluded.list({ propertyId })).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(manage.update({ id, status: 'archived' })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
    await client.pricingRule.update({ id, status: 'active' });
    await expect(manage.update({ id, name: 'New' })).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(manage.remove({ id })).rejects.toMatchObject({ code: 'NOT_ALLOWED' });

    const baseline = { method: 'percent' as const, value: 10 };

    for (const fields of [
      { method: 'amount' as const, value: 0.5 },
      { value: 100.1 },
      { quantity: 0 },
      { startDate: '2026-12-11', endDate: '2026-12-10' },
      { categoryId: 'restaurant-only' },
      { closedDates: ['2026-02-30'] },
      { windows: [{ weekdays: [7] }] },
      { windows: [{ months: [13] }] },
      { windows: [{ monthDays: [32] }] },
      { windows: [{ start: '17:00', end: '17:00' }] },
      { windows: [{ start: '12:00' }] },
    ]) {
      await expect(
        client.pricingRule.update({ id, settings: { ...baseline, ...fields } }),
      ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    }

    expect(await manage.get({ id })).toMatchObject({
      name: 'Offer',
      settings: { method: 'fixed', value: 100 },
    });
  });
});

it('quotes the cheapest eligible rule against the original price across offers', async () => {
  const client = clientAs(newOrg());
  const place = await hotel(client);
  const other = await hotel(client);
  const stay = stayOf(place, 3, 4);
  const input = { propertyId: place.property.id, kind: 'room' as const, name: 'Room offer' };
  const from = async () => (await client.accommodation.quote(stay)).price.roomTotal;

  const first = await client.pricingRule.create({
    ...input,
    settings: { method: 'amount', value: 5_000 },
  });

  const second = await client.pricingRule.create({
    ...input,
    settings: { method: 'percent', value: 10 },
  });

  const higher = await client.pricingRule.create({
    ...input,
    settings: { method: 'fixed', value: NIGHT + 1 },
  });

  const excluded = await client.pricingRule.create({
    ...input,
    settings: { method: 'fixed', value: 0, excludedProductIds: [place.roomType.productId ?? ''] },
  });

  const elsewhere = await client.pricingRule.create({
    ...input,
    propertyId: other.property.id,
    settings: { method: 'fixed', value: 0 },
  });

  const service = await client.pricingRule.create({
    ...input,
    kind: 'service',
    settings: { method: 'fixed', value: 0 },
  });

  for (const rule of [first, second, higher, excluded, elsewhere, service]) {
    await client.pricingRule.update({ id: rule.id, status: 'active' });
  }

  expect(await from()).toBe(90_000);
  await client.pricingRule.update({ id: second.id, status: 'archived' });
  expect(await from()).toBe(95_000);
  await client.pricingRule.update({ id: first.id, status: 'draft' });
  expect(await from()).toBe(NIGHT);
});
