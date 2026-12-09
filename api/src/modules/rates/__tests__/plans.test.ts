import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { ALL, clientAs, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';

describe('the status a new rate plan starts in', () => {
  it('starts active for a member who may publish rates, and draft when asked', async () => {
    const client = clientAs(newOrg());
    const { property } = await hotel(client);
    const fields = { propertyId: property.id, name: 'Members' };

    await expect(client.ratePlan.create({ ...fields, code: 'MEM' })).resolves.toMatchObject({
      status: 'active',
    });
    await expect(
      client.ratePlan.create({ ...fields, code: 'DRAFT', status: 'draft' }),
    ).resolves.toMatchObject({ status: 'draft' });
  });

  it('starts draft for a member who may not publish, and refuses an active one', async () => {
    const orgId = newOrg();
    const { property } = await hotel(clientAs(orgId));

    const editor = clientAs(
      orgId,
      ALL.filter((action) => action !== PERMISSIONS.ratePublish),
    );

    const fields = { propertyId: property.id, name: 'Members' };

    await expect(editor.ratePlan.create({ ...fields, code: 'MEM' })).resolves.toMatchObject({
      status: 'draft',
    });
    await expect(
      editor.ratePlan.create({ ...fields, code: 'LIVE', status: 'active' }),
    ).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: PERMISSIONS.ratePublish },
    });
  });
});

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

describe('editing a translated rate plan', () => {
  const translations = { mn: { name: 'Гишүүний үнэ', description: 'Гишүүдэд зориулсан үнэ' } };

  it('checks a new stay limit against the saved limit before saving the translation', async () => {
    const client = clientAs(newOrg());
    const { property } = await hotel(client);
    const fields = { propertyId: property.id, code: 'MEM', name: 'Members', translations };

    await expect(
      client.ratePlan.create({ ...fields, minStay: 3, maxStay: 2 }),
    ).rejects.toMatchObject({ code: 'MIN_STAY_ABOVE_MAX' });

    const plan = await client.ratePlan.create({ ...fields, minStay: 2, maxStay: 2 });
    const id = plan.id;

    for (const change of [{ minStay: 3 }, { maxStay: 1 }]) {
      await expect(
        client.ratePlan.update({ id, ...change, translations: {} }),
      ).rejects.toMatchObject({
        code: 'MIN_STAY_ABOVE_MAX',
      });
    }

    await expect(client.ratePlan.get({ id })).resolves.toMatchObject({
      minStay: 2,
      maxStay: 2,
      translations,
    });
    await client.ratePlan.update({ id, maxStay: null, minStay: 3 });
    await expect(client.ratePlan.get({ id })).resolves.toMatchObject({
      minStay: 3,
      maxStay: null,
      translations,
    });
  });

  it('derives from a base plan in the same property and keeps the saved parent on refusal', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const other = await hotel(client);
    const propertyId = place.property.id;

    const sibling = await client.ratePlan.create({
      propertyId,
      code: 'FAMILY',
      name: 'Family',
      parentId: place.plan.id,
    });

    const member = await client.ratePlan.create({ propertyId, code: 'MEM', name: 'Members' });
    const id = member.id;

    await expect(client.ratePlan.update({ id, parentId: id, translations })).rejects.toMatchObject({
      code: 'INVALID_PARENT',
    });
    await client.ratePlan.update({ id, parentId: place.plan.id, translations });

    await expect(
      client.ratePlan.update({ id, parentId: sibling.id, translations: {} }),
    ).rejects.toMatchObject({ code: 'INVALID_PARENT' });
    await expect(
      client.ratePlan.update({ id, parentId: other.plan.id, translations: {} }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY', data: { field: 'parentId' } });

    await expect(client.ratePlan.get({ id })).resolves.toMatchObject({
      name: 'Members',
      parentId: place.plan.id,
      translations,
    });
  });

  it('refuses a duplicate code on creation or edit without changing either plan', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const propertyId = place.property.id;
    const code = place.plan.code;
    const taken = { code: 'TAKEN', data: { field: 'code' } };

    await expect(
      client.ratePlan.create({ propertyId, code, name: 'Members', translations }),
    ).rejects.toMatchObject(taken);

    const member = await client.ratePlan.create({
      propertyId,
      code: 'MEM',
      name: 'Members',
      translations,
    });

    await expect(
      client.ratePlan.update({ id: member.id, code, translations: {} }),
    ).rejects.toMatchObject(taken);
    await expect(client.ratePlan.get({ id: member.id })).resolves.toMatchObject({
      code: 'MEM',
      translations,
    });
    await expect(client.ratePlan.get({ id: place.plan.id })).resolves.toMatchObject({
      code,
      translations: {},
    });
  });
});
