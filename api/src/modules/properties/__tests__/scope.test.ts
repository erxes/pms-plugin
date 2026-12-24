import { describe, expect, it } from 'vite-plus/test';
import { estate } from '#/test/estate.ts';
import { staffIn } from '#/test/helpers.ts';

const refused = (propertyId: string | null) => ({
  defined: true,
  code: 'PROPERTY_ACCESS',
  data: { propertyId },
});

const account = { bankCode: '050000', accountNumber: '5012345678', recipient: 'Khan Hotel LLC' };

describe('properties scoped to the member’s property', () => {
  it('property.list shows an assigned member only their property', async () => {
    const { org, owner, a, b } = await estate();

    const ids = async (client: typeof owner) =>
      (await client.property.list({})).items.map((property) => property.id).toSorted();

    await expect(ids(a.staff)).resolves.toEqual([a.property.id]);
    await expect(ids(b.staff)).resolves.toEqual([b.property.id]);
    await expect(ids(owner)).resolves.toEqual([a.property.id, b.property.id].toSorted());
    // A member PMS assigns nowhere has no PMS role, so no right to list properties.
    await expect(ids(await staffIn(org, null))).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(a.staff.property.list({ limit: 10 })).resolves.toMatchObject({
      items: [{ id: a.property.id }],
      totalCount: 1,
    });
  });

  it('property.get with Property B id refuses Property A staff', async () => {
    const { a, b } = await estate();

    await expect(a.staff.property.get({ id: b.property.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(a.staff.property.get({ id: a.property.id })).resolves.toMatchObject({
      id: a.property.id,
    });
  });

  it('property.update on A leaves B unchanged', async () => {
    const { owner, a, b } = await estate();
    const before = await owner.property.get({ id: b.property.id });

    await a.staff.property.update({ id: a.property.id, name: 'Saruul House' });

    await expect(owner.property.get({ id: b.property.id })).resolves.toEqual(before);
    await expect(
      a.staff.property.update({ id: b.property.id, name: 'Taken' }),
    ).rejects.toMatchObject(refused(b.property.id));
    await expect(owner.property.get({ id: b.property.id })).resolves.toEqual(before);
  });

  it('property.create needs every-property access', async () => {
    const { owner, a } = await estate();
    const fields = { code: 'NEW', name: 'New', timezone: 'UTC', currency: 'MNT' };

    await expect(a.staff.property.create(fields)).rejects.toMatchObject(refused(null));
    await expect(owner.property.create(fields)).resolves.toMatchObject({ code: 'NEW' });
  });

  it('property.setBankTransfer for A does not change B', async () => {
    const { owner, a, b } = await estate();
    const before = await owner.property.get({ id: b.property.id });

    await expect(
      a.staff.property.setBankTransfer({ propertyId: a.property.id, on: true, ...account }),
    ).resolves.toEqual({ on: true, ...account });

    await expect(owner.property.get({ id: b.property.id })).resolves.toEqual(before);
    await expect(
      a.staff.property.setBankTransfer({ propertyId: b.property.id, on: true, ...account }),
    ).rejects.toMatchObject(refused(b.property.id));
  });

  it('property payments refuse Property A staff on B', async () => {
    const { a, b } = await estate();

    await expect(a.staff.property.payments({ propertyId: b.property.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(
      a.staff.property.setPayments({ propertyId: b.property.id, gatewayIds: [], ebarimtId: null }),
    ).rejects.toMatchObject(refused(b.property.id));
    await expect(
      a.staff.property.setPayments({ propertyId: a.property.id, gatewayIds: [], ebarimtId: null }),
    ).resolves.toEqual({ gatewayIds: [], noReceiptGatewayIds: [], ebarimtId: null });
  });

  it('property.setArchived, remove and removeImported refuse Property A staff on B', async () => {
    const { owner, a, b } = await estate();
    const before = await owner.property.get({ id: b.property.id });

    await expect(
      a.staff.property.setArchived({ id: b.property.id, archived: true }),
    ).rejects.toMatchObject(refused(b.property.id));
    await expect(a.staff.property.remove({ id: b.property.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(
      a.staff.property.removeImported({ id: b.property.id, preview: true }),
    ).rejects.toMatchObject(refused(b.property.id));
    await expect(owner.property.get({ id: b.property.id })).resolves.toEqual(before);
  });
});
