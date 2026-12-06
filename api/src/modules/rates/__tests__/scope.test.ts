import { describe, expect, it } from 'vite-plus/test';
import { estate } from '#/test/estate.ts';
import { daysFromNow, NIGHT } from '#/test/helpers.ts';

const refused = (propertyId: string | null) => ({
  defined: true,
  code: 'PROPERTY_ACCESS',
  data: { propertyId },
});

const settings = { method: 'percent' as const, value: 10 };

describe('rates and pricing scoped to a property', () => {
  it('rate.create with a Property B room type on an A plan is refused', async () => {
    const { owner, a, b } = await estate();

    await expect(
      owner.rate.create({ ratePlanId: a.plan.id, roomTypeId: b.roomType.id, amount: NIGHT }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY', data: { field: 'roomTypeId' } });
    await expect(
      a.staff.rate.create({ ratePlanId: b.plan.id, roomTypeId: b.roomType.id, amount: NIGHT }),
    ).rejects.toMatchObject(refused(b.property.id));
    await expect(a.staff.rate.list({ ratePlanId: b.plan.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
  });

  it('ratePlan.create with a Property B parent plan is refused', async () => {
    const { owner, a, b } = await estate();

    await expect(
      owner.ratePlan.create({
        propertyId: a.property.id,
        code: 'MEM',
        name: 'Members',
        parentId: b.plan.id,
        adjustPercent: -10,
      }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY', data: { field: 'parentId' } });
    await expect(
      owner.ratePlan.update({ id: a.plan.id, parentId: b.plan.id }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY', data: { field: 'parentId' } });
  });

  it('ratePlan.list shows only the plans of the property it names', async () => {
    const { owner, a, b } = await estate();

    await expect(owner.ratePlan.list({ propertyId: a.property.id })).resolves.toMatchObject({
      items: [{ id: a.plan.id }],
    });
    await expect(a.staff.ratePlan.list({ propertyId: b.property.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(
      owner.ratePlan.get({ id: b.plan.id, propertyId: a.property.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'rate_plan' } });
    await expect(
      a.staff.ratePlan.setStatus({ id: b.plan.id, status: 'inactive' }),
    ).rejects.toMatchObject(refused(b.property.id));
  });

  it('a price of B is not changed through A', async () => {
    const { owner, a, b } = await estate();
    const [price] = (await owner.rate.list({ ratePlanId: b.plan.id })).items;
    const id = price?.id ?? '';
    const fields = { roomTypeId: b.roomType.id, amount: 2 * NIGHT };

    await expect(a.staff.rate.update({ id, ...fields })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(a.staff.rate.remove({ id })).rejects.toMatchObject(refused(b.property.id));
    await expect(
      owner.rate.update({ id, propertyId: a.property.id, ...fields }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'price' } });
    await expect(owner.rate.list({ ratePlanId: b.plan.id })).resolves.toMatchObject({
      items: [{ id, amount: NIGHT }],
    });
  });

  it('restrictions of B are not reached through A', async () => {
    const { owner, a, b } = await estate();
    const dates = { dateFrom: daysFromNow(10), dateTo: daysFromNow(12), stopSell: true };
    const restriction = await owner.restriction.create({ propertyId: b.property.id, ...dates });

    await expect(a.staff.restriction.list({ propertyId: b.property.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(
      a.staff.restriction.create({ propertyId: b.property.id, ...dates }),
    ).rejects.toMatchObject(refused(b.property.id));
    await expect(a.staff.restriction.remove({ id: restriction.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(
      owner.restriction.create({ propertyId: a.property.id, ratePlanId: b.plan.id, ...dates }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY', data: { field: 'ratePlanId' } });
    await expect(owner.restriction.list({ propertyId: a.property.id })).resolves.toEqual({
      items: [],
    });

    const own = await owner.restriction.create({ propertyId: a.property.id, ...dates });

    await expect(
      owner.restriction.update({ id: own.id, ...dates, ratePlanId: b.plan.id }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY', data: { field: 'ratePlanId' } });
    await expect(
      owner.restriction.update({ id: own.id, ...dates, roomTypeId: b.roomType.id }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY', data: { field: 'roomTypeId' } });
  });

  it('pricing rules of B are not reached through A', async () => {
    const { owner, a, b } = await estate();
    const fields = { name: 'Weekend', kind: 'room' as const, settings };
    const rule = await owner.pricingRule.create({ propertyId: b.property.id, ...fields });

    await expect(
      a.staff.pricingRule.create({ propertyId: b.property.id, ...fields }),
    ).rejects.toMatchObject(refused(b.property.id));
    await expect(a.staff.pricingRule.list({ propertyId: b.property.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(a.staff.pricingRule.get({ id: rule.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(a.staff.pricingRule.update({ id: rule.id, name: 'Taken' })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(
      owner.pricingRule.remove({ id: rule.id, propertyId: a.property.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'price' } });
    await expect(owner.pricingRule.get({ id: rule.id })).resolves.toMatchObject({
      name: 'Weekend',
    });
  });

  it('room types of B are not reached through A', async () => {
    const { owner, a, b } = await estate();

    await expect(a.staff.roomType.list({ propertyId: b.property.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(
      a.staff.roomType.create({ propertyId: b.property.id, code: 'DLX', name: 'Deluxe' }),
    ).rejects.toMatchObject(refused(b.property.id));
    await expect(a.staff.roomType.get({ id: b.roomType.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(a.staff.roomType.remove({ id: b.roomType.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(
      owner.roomType.update({ id: b.roomType.id, propertyId: a.property.id, name: 'Taken' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'room_type' } });
    await expect(owner.roomType.list({ propertyId: a.property.id })).resolves.toMatchObject({
      items: [{ id: a.roomType.id }],
    });
  });
});
