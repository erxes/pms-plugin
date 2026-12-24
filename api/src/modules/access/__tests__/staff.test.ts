import { createRouterClient } from '@orpc/server';
import { describe, expect, it } from 'vite-plus/test';
import { router } from '#/router.ts';
import { ALL, auditEntriesOf, clientAs, hotel, memberAs, newOrg, staffIn } from '#/test/helpers.ts';
import { addMember } from '#/test/fake-team.ts';

// A core owner, who needs no staff row of their own, so `staff.list` shows only the members'.
/** The organisation's owner; core lists `clerk`, whom the tests assign. */
const ownerOf = (org: string) => {
  addMember(org, 'clerk');

  return clientAs(org, ALL, `owner-${org}`, 'owner');
};

// Assigned without a role or outlets: no PMS role, and every outlet of the property.
const NO_ROLE = { roleId: null, outletIds: [] };

describe('staff assignment', () => {
  it('staff.assign needs every-property access', async () => {
    const org = newOrg();
    const place = await hotel(clientAs(org));
    const manager = await staffIn(org, place.property.id, 'manager');

    await expect(
      manager.staff.assign({ userId: 'clerk', propertyId: place.property.id }),
    ).rejects.toMatchObject({ code: 'PROPERTY_ACCESS', data: { propertyId: null } });
    await expect(manager.staff.list()).rejects.toMatchObject({ code: 'PROPERTY_ACCESS' });
  });

  it('staff.assign needs pms.property.manage', async () => {
    const org = newOrg();
    const place = await hotel(clientAs(org));

    await expect(
      clientAs(org, ['pms.property.all']).staff.assign({
        userId: 'clerk',
        propertyId: place.property.id,
      }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED', data: { permission: 'pms.property.manage' } });
  });

  it('staff.assign refuses an unknown property', async () => {
    const owner = ownerOf(newOrg());

    await expect(
      owner.staff.assign({ userId: 'clerk', propertyId: 'no-such-property' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'property' } });

    // Another organisation's property is unknown here too.
    const theirs = await hotel(clientAs(newOrg()));

    await expect(
      owner.staff.assign({ userId: 'clerk', propertyId: theirs.property.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'property' } });
  });

  it('staff.assign refuses an archived property', async () => {
    const owner = ownerOf(newOrg());
    const place = await hotel(owner);

    await owner.property.setArchived({ id: place.property.id, archived: true });

    await expect(
      owner.staff.assign({ userId: 'clerk', propertyId: place.property.id }),
    ).rejects.toMatchObject({ code: 'WRONG_STATUS', data: { status: 'archived' } });
  });

  it('staff.assign writes an audit row', async () => {
    const org = newOrg();
    const owner = ownerOf(org);
    const place = await hotel(owner);

    await expect(
      owner.staff.assign({ userId: 'clerk', propertyId: place.property.id }),
    ).resolves.toEqual({ userId: 'clerk', propertyId: place.property.id, ...NO_ROLE });
    await owner.staff.unassign({ userId: 'clerk' });

    expect(
      (await auditEntriesOf(org)).filter(({ action }) => action.startsWith('pms.staff.')),
    ).toEqual([
      {
        action: 'pms.staff.assigned',
        targetType: 'settings',
        targetId: 'clerk',
        changes: { userId: 'clerk', propertyId: place.property.id, ...NO_ROLE },
      },
      {
        action: 'pms.staff.unassigned',
        targetType: 'settings',
        targetId: 'clerk',
        changes: null,
      },
    ]);
  });

  it('staff.assign moves a member, null gives every property and unassign takes them off', async () => {
    const org = newOrg();
    const owner = ownerOf(org);
    const first = await hotel(owner);
    const second = await hotel(owner);

    await owner.staff.assign({ userId: 'clerk', propertyId: first.property.id });
    await owner.staff.assign({ userId: 'clerk', propertyId: second.property.id });

    expect((await owner.staff.list()).items).toEqual([
      { userId: 'clerk', propertyId: second.property.id, ...NO_ROLE },
    ]);

    await expect(owner.staff.assign({ userId: 'clerk', propertyId: null })).resolves.toEqual({
      userId: 'clerk',
      propertyId: null,
      ...NO_ROLE,
    });
    expect((await owner.staff.list()).items).toEqual([
      { userId: 'clerk', propertyId: null, ...NO_ROLE },
    ]);

    await expect(owner.staff.unassign({ userId: 'clerk' })).resolves.toEqual({ userId: 'clerk' });

    expect((await owner.staff.list()).items).toEqual([]);
  });

  it('staff.unassign takes a member’s rights away', async () => {
    const org = newOrg();
    const owner = ownerOf(org);
    const place = await hotel(owner);
    const desk = (await owner.role.list()).items.find((role) => role.presetKey === 'front_desk');

    await owner.staff.assign({ userId: 'clerk', propertyId: null, roleId: desk?.id ?? '' });

    const clerk = createRouterClient(router, { context: { member: memberAs(org, [], 'clerk') } });

    await expect(clerk.room.list({ propertyId: place.property.id })).resolves.toBeDefined();

    await owner.staff.unassign({ userId: 'clerk' });

    await expect(clerk.room.list({ propertyId: place.property.id })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
  });

  it("staff.list lists only this organisation's assignments", async () => {
    const [orgA, orgB] = [newOrg(), newOrg()];
    const ownerA = ownerOf(orgA);
    const ownerB = ownerOf(orgB);
    const placeA = await hotel(ownerA);
    const placeB = await hotel(ownerB);

    addMember(orgA, 'clerk-a');
    addMember(orgB, 'clerk-b');
    await ownerA.staff.assign({ userId: 'clerk-a', propertyId: placeA.property.id });
    await ownerB.staff.assign({ userId: 'clerk-b', propertyId: placeB.property.id });

    expect((await ownerA.staff.list()).items).toEqual([
      { userId: 'clerk-a', propertyId: placeA.property.id, ...NO_ROLE },
    ]);
    expect((await ownerB.staff.list()).items).toEqual([
      { userId: 'clerk-b', propertyId: placeB.property.id, ...NO_ROLE },
    ]);
  });
});

describe('staff roles and outlets', () => {
  it('keeps a member’s outlets while they stay in the property, and refuses another property’s', async () => {
    const org = newOrg();
    const owner = ownerOf(org);
    const first = await hotel(owner);
    const second = await hotel(owner);
    const bar = await owner.outlet.create({ propertyId: first.property.id, name: 'Bar' });
    const elsewhere = await owner.outlet.create({ propertyId: second.property.id, name: 'Cafe' });
    const cashier = (await owner.role.list()).items.find((role) => role.presetKey === 'cashier');
    const roleId = cashier?.id ?? '';

    await owner.staff.assign({
      userId: 'clerk',
      propertyId: first.property.id,
      roleId,
      outletIds: [bar.id],
    });
    await expect(
      owner.staff.assign({ userId: 'clerk', propertyId: first.property.id }),
    ).resolves.toEqual({
      userId: 'clerk',
      propertyId: first.property.id,
      roleId,
      outletIds: [bar.id],
    });
    await expect(
      owner.staff.assign({
        userId: 'clerk',
        propertyId: first.property.id,
        outletIds: [elsewhere.id],
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'outlet' } });
    await expect(
      owner.staff.assign({
        userId: 'clerk',
        propertyId: first.property.id,
        roleId: 'no-such-role',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'role' } });
    await expect(
      owner.staff.assign({ userId: 'clerk', propertyId: second.property.id }),
    ).resolves.toEqual({ userId: 'clerk', propertyId: second.property.id, roleId, outletIds: [] });
  });
});
