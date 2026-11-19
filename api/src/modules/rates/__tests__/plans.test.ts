import { describe, expect, it } from 'vite-plus/test';
import { clientAs, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';

describe('derived rate plans', () => {
  it('refuses a parent for a plan that other plans derive from', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);

    const child = await client.ratePlan.create({
      propertyId: place.property.id,
      code: 'MEM',
      name: 'Members',
      parentId: place.plan.id,
      adjustPercent: -10,
    });

    await client.ratePlan.setStatus({ id: child.id, status: 'active' });

    const other = await client.ratePlan.create({
      propertyId: place.property.id,
      code: 'RACK',
      name: 'Rack',
    });

    await client.rate.create({
      ratePlanId: other.id,
      roomTypeId: place.roomType.id,
      amount: 3 * NIGHT,
    });

    await expect(
      client.ratePlan.update({ id: place.plan.id, parentId: other.id }),
    ).rejects.toMatchObject({ code: 'INVALID_PARENT' });

    // The plan keeps its own prices, and the plan derived from it follows them.
    const priceOn = async (ratePlanId: string) =>
      (await client.reservation.create({ ...stayOf(place, 5, 6), ratePlanId, hold: false }))
        .totalAmount;

    expect(await priceOn(place.plan.id)).toBe(NIGHT);
    expect(await priceOn(child.id)).toBe(0.9 * NIGHT);
  });
});
