import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { addMember } from '#/test/fake-team.ts';
import { ALL, clientAs, hotel, newOrg } from '#/test/helpers.ts';

/** A manager PMS let manage staff and see checks in every property, but not take payments. */
const MANAGER = [
  PERMISSIONS.view,
  PERMISSIONS.propertyManage,
  PERMISSIONS.propertyAll,
  PERMISSIONS.checkView,
];

const hotelWithManager = async () => {
  const org = newOrg();
  const owner = clientAs(org, ALL, `owner-${org}`, 'owner');
  const place = await hotel(owner, 1);
  const manager = clientAs(org, MANAGER, 'manager');

  addMember(org, 'manager');
  addMember(org, 'clerk');

  return { org, owner, manager, propertyId: place.property.id };
};

const refusedFor = (permission: string) => ({ code: 'NOT_ALLOWED', data: { permission } });

describe('granting no more than one holds', () => {
  it('lets a manager make a role only of rights they hold', async () => {
    const { manager } = await hotelWithManager();

    await expect(
      manager.role.create({ name: 'Касс', permissions: [PERMISSIONS.checkPay] }),
    ).rejects.toMatchObject(refusedFor(PERMISSIONS.checkPay));
    await expect(
      manager.role.create({ name: 'Харагч', permissions: [PERMISSIONS.checkView] }),
    ).resolves.toMatchObject({ permissions: [PERMISSIONS.checkView] });
  });

  it('lets a manager keep what a role grants but add only what they hold', async () => {
    const { owner, manager } = await hotelWithManager();

    const role = await owner.role.create({
      name: 'Касс',
      permissions: [PERMISSIONS.checkView, PERMISSIONS.checkPay],
    });

    await expect(manager.role.update({ id: role.id, name: 'Бар' })).resolves.toMatchObject({
      name: 'Бар',
      permissions: [PERMISSIONS.checkPay, PERMISSIONS.checkView],
    });
    await expect(
      manager.role.update({
        id: role.id,
        name: 'Бар',
        permissions: [PERMISSIONS.checkView, PERMISSIONS.checkPay, PERMISSIONS.checkWork],
      }),
    ).rejects.toMatchObject(refusedFor(PERMISSIONS.checkWork));
  });

  it('refuses a manager changing their own role or place', async () => {
    const { org, manager, propertyId } = await hotelWithManager();
    const own = `test-role-${org}-manager`;

    await expect(manager.role.update({ id: own, name: 'Бүх эрх' })).rejects.toMatchObject({
      code: 'OWN_ACCESS',
    });
    await expect(manager.staff.assign({ userId: 'manager', propertyId })).rejects.toMatchObject({
      code: 'OWN_ACCESS',
    });
    await expect(manager.staff.unassign({ userId: 'manager' })).rejects.toMatchObject({
      code: 'OWN_ACCESS',
    });
  });

  it('refuses a manager giving a member a role with more than they hold', async () => {
    const { owner, manager, propertyId } = await hotelWithManager();
    const roles = (await owner.role.list()).items;
    const cashier = roles.find((role) => role.presetKey === 'cashier');

    const viewer = await owner.role.create({
      name: 'Харагч',
      permissions: [PERMISSIONS.checkView],
    });

    await expect(
      manager.staff.assign({ userId: 'clerk', propertyId, roleId: cashier?.id }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(
      manager.staff.assign({ userId: 'clerk', propertyId, roleId: viewer.id }),
    ).resolves.toMatchObject({ userId: 'clerk', roleId: viewer.id });

    // Moving the member keeps their role, which is not given anew.
    await owner.staff.assign({ userId: 'clerk', propertyId, roleId: cashier?.id });

    await expect(
      manager.staff.assign({ userId: 'clerk', propertyId: null }),
    ).resolves.toMatchObject({ roleId: cashier?.id, propertyId: null });
  });

  it('lets core’s owner give any role, and refuses a member core does not list', async () => {
    const { owner, propertyId } = await hotelWithManager();
    const cashier = (await owner.role.list()).items.find((role) => role.presetKey === 'cashier');

    await expect(
      owner.staff.assign({ userId: 'clerk', propertyId, roleId: cashier?.id }),
    ).resolves.toMatchObject({ roleId: cashier?.id });
    await expect(owner.staff.assign({ userId: 'stranger', propertyId })).rejects.toMatchObject({
      code: 'NO_SUCH_MEMBER',
    });
  });
});
