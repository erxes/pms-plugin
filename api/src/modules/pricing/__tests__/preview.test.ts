import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';

const sale = {
  unitPrice: 107,
  quantity: 4,
  subtotal: 428,
  createdAt: '2026-12-04T13:59:00Z',
  checkoutAt: '2026-12-04T22:45:00+05:00',
};

const setup = async () => {
  const orgId = newOrg();
  const client = clientAs(orgId);
  const { property } = await hotel(client);
  await client.property.update({ id: property.id, timezone: 'Asia/Ulaanbaatar' });

  const rule = await client.pricingRule.create({
    name: 'Simulation',
    propertyId: property.id,
    kind: 'restaurant',
    settings: { method: 'percent', value: 10 },
  });

  const id = rule.id;

  return { api: client.pricingRule, id, orgId, propertyId: property.id };
};

describe('previewing a pricing rule', () => {
  it('checks overnight windows against their starting day in the property time zone', async () => {
    const { api, id, orgId } = await setup();

    const settings = {
      method: 'amount' as const,
      value: 7,
      startDate: '2026-12-04',
      endDate: '2026-12-04',
      closedDates: ['2026-12-05'],
      windows: [{ weekdays: [5], months: [12], monthDays: [4], start: '22:00', end: '02:00' }],
    };

    await api.update({ id, settings });
    const preview = (checkoutAt: string) => api.preview({ ...sale, id, checkoutAt });
    await expect(preview('2026-12-04T14:00:00Z')).resolves.toEqual({
      eligible: true,
      unitPrice: 100,
    });
    await expect(preview(sale.checkoutAt)).resolves.toEqual({ eligible: true, unitPrice: 100 });
    await expect(preview('2026-12-04T18:00:00Z')).resolves.toEqual({
      eligible: false,
      unitPrice: 107,
    });
    await expect(preview(sale.createdAt)).resolves.toEqual({ eligible: false, unitPrice: 107 });
    await api.update({ id, settings: { ...settings, moment: 'orderCreated' } });
    await expect(preview(sale.checkoutAt)).resolves.toEqual({ eligible: false, unitPrice: 107 });
    await api.update({ id, settings: { ...settings, moment: 'either' } });
    await expect(
      api.preview({ ...sale, id, createdAt: sale.checkoutAt, checkoutAt: '2026-12-05T12:00:00Z' }),
    ).resolves.toEqual({ eligible: true, unitPrice: 100 });
    await api.update({ id, settings: { ...settings, closedDates: ['2026-12-04'] } });
    await expect(preview(sale.checkoutAt)).resolves.toEqual({ eligible: false, unitPrice: 107 });
    await expect(
      clientAs(orgId, [PERMISSIONS.view]).pricingRule.preview({ ...sale, id }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(clientAs(newOrg()).pricingRule.preview({ ...sale, id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('combines exact counts, subtotal, category and product conditions, with exclusions winning', async () => {
    const { api, id } = await setup();

    const settings = {
      method: 'percent' as const,
      value: 12.5,
      quantity: 4,
      quantityMode: 'exact' as const,
      minSubtotal: 428,
      categoryId: 'meals',
      productIds: ['soup', 'tea'],
      excludedProductIds: ['tea'],
    };

    await api.update({ id, settings });
    const line = { ...sale, id, productId: 'soup', categoryId: 'meals' };
    expect(await api.preview(line)).toEqual({ unitPrice: 94, eligible: true });

    for (const change of [
      { quantity: 3 },
      { quantity: 5 },
      { categoryId: 'dessert' },
      { productId: 'tea' },
      { productId: 'pie' },
      { productId: null },
      { subtotal: 427 },
    ]) {
      expect(await api.preview({ ...line, ...change })).toEqual({
        unitPrice: 107,
        eligible: false,
      });
    }

    await api.update({
      id,
      settings: { method: 'amount', value: 9, quantityMode: 'every', quantity: 3 },
    });
    expect(await api.preview(line)).toEqual({ unitPrice: 101, eligible: true });
    expect(await api.preview({ ...line, quantity: 2 })).toEqual({
      unitPrice: 107,
      eligible: false,
    });
    expect(await api.preview({ ...line, quantity: 6 })).toEqual({ unitPrice: 98, eligible: true });
    await api.update({ id, settings: { method: 'fixed', value: 200 } });
    expect(await api.preview(line)).toEqual({ unitPrice: 107, eligible: true });
    await api.update({ id, settings: { method: 'amount', value: 200 } });
    expect(await api.preview(line)).toEqual({ unitPrice: 0, eligible: true });
  });

  it('matches chosen months and days on an all-day window', async () => {
    const { api, id } = await setup();
    await api.update({
      id,
      settings: { method: 'amount', value: 1, windows: [{ months: [2, 12], monthDays: [4, 28] }] },
    });

    const eligible = async (day: string) =>
      (await api.preview({ ...sale, id, checkoutAt: day + 'T04:00:00Z' })).eligible;

    expect(await eligible('2026-12-04')).toBe(true);
    expect(await eligible('2026-02-28')).toBe(true);
    expect(await eligible('2026-11-04')).toBe(false);
    expect(await eligible('2026-12-05')).toBe(false);
  });
});

describe('calendar limits on a saved rule', () => {
  it('treats a start-only rule, end-only rule and a single blackout as independent local dates', async () => {
    const { api, id } = await setup();
    const settings = { method: 'fixed' as const, value: 7 };

    const on = async (checkoutAt: string) =>
      (await api.preview({ ...sale, id, checkoutAt })).eligible;

    const nov30 = '2026-11-30T15:59:00Z';
    const dec01 = '2026-11-30T16:00:00Z';
    const dec02 = '2026-12-01T16:00:00Z';

    await api.update({ id, settings: { ...settings, startDate: '2026-12-01' } });
    expect(await on(nov30)).toBe(false);
    expect(await on(dec01)).toBe(true);
    expect(await on(dec02)).toBe(true);
    await api.update({ id, settings: { ...settings, endDate: '2026-12-01' } });
    expect(await on(nov30)).toBe(true);
    expect(await on(dec01)).toBe(true);
    expect(await on(dec02)).toBe(false);
    await api.update({ id, settings: { ...settings, closedDates: ['2026-12-01'] } });
    expect(await on(nov30)).toBe(true);
    expect(await on(dec01)).toBe(false);
    expect(await on(dec02)).toBe(true);
  });

  it('accepts either of two shifts on the chosen weekday and excludes their closing minutes', async () => {
    const { api, id } = await setup();

    const windows = [
      { weekdays: [5], start: '08:00', end: '10:00' },
      { weekdays: [5], start: '18:00', end: '19:00' },
    ];

    await api.update({ id, settings: { method: 'amount', value: 7, windows } });

    const eligible = async (at: string) =>
      (await api.preview({ ...sale, id, checkoutAt: at + ':00+08:00' })).eligible;

    for (const [time, result] of [
      ['2026-12-04T07:59', false],
      ['2026-12-04T08:00', true],
      ['2026-12-04T09:59', true],
      ['2026-12-04T10:00', false],
      ['2026-12-04T18:30', true],
      ['2026-12-04T19:00', false],
      ['2026-12-03T08:15', false],
      ['2026-12-05T18:45', false],
    ] as const) {
      expect(await eligible(time)).toBe(result);
    }

    await api.update({
      id,
      settings: { method: 'amount', value: 7, windows: [{ weekdays: [5] }] },
    });
    expect(await eligible('2026-12-04T00:00')).toBe(true);
    expect(await eligible('2026-12-04T23:59')).toBe(true);
    expect(await eligible('2026-12-05T00:00')).toBe(false);
    await api.update({
      id,
      settings: { method: 'amount', value: 7, windows: [{ start: '12:00', end: '13:00' }] },
    });
    expect(await eligible('2026-12-05T12:30')).toBe(true);
    expect(await eligible('2026-12-05T13:00')).toBe(false);
  });
});
