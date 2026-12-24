import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { staffOutlets } from '#/db/schema/staff.ts';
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
  });

  it('refuses a manager widening where a member holds a role with more than they hold', async () => {
    const { owner, manager, propertyId } = await hotelWithManager();
    const cashier = (await owner.role.list()).items.find((role) => role.presetKey === 'cashier');

    await owner.staff.assign({ userId: 'clerk', propertyId, roleId: cashier?.id });

    await expect(manager.staff.assign({ userId: 'clerk', propertyId: null })).rejects.toMatchObject(
      { code: 'NOT_ALLOWED' },
    );
    expect((await owner.staff.list({})).items.find((row) => row.userId === 'clerk')).toMatchObject({
      propertyId,
    });

    // Nothing changes, so nothing is granted.
    await expect(manager.staff.assign({ userId: 'clerk', propertyId })).resolves.toMatchObject({
      roleId: cashier?.id,
    });
  });

  it('refuses a manager limited to one outlet giving POS work at more outlets', async () => {
    const { org, owner, manager, propertyId } = await hotelWithManager();
    const bar = await owner.outlet.create({ propertyId, name: 'Бар' });
    const grill = await owner.outlet.create({ propertyId, name: 'Грилл' });

    const viewer = await owner.role.create({
      name: 'Харагч',
      permissions: [PERMISSIONS.checkView],
    });

    // The manager's own row is there once they have made a call.
    await manager.role.list();
    await withOrg(org, (tx) =>
      tx.insert(staffOutlets).values({ orgId: org, userId: 'manager', outletId: bar.id }),
    );

    const give = (outletIds?: string[]) =>
      manager.staff.assign({ userId: 'clerk', propertyId, roleId: viewer.id, outletIds });

    await expect(give([bar.id])).resolves.toMatchObject({ outletIds: [bar.id] });
    await expect(give([bar.id, grill.id])).rejects.toMatchObject({ code: 'NOT_IN_OUTLET' });
    await expect(give([])).rejects.toMatchObject({ code: 'NOT_IN_OUTLET' });
  });

  it('lets a manager narrow where a member works, whatever their role grants', async () => {
    const { owner, manager, propertyId } = await hotelWithManager();
    const cashier = (await owner.role.list()).items.find((role) => role.presetKey === 'cashier');
    const bar = await owner.outlet.create({ propertyId, name: 'Бар' });
    const grill = await owner.outlet.create({ propertyId, name: 'Грилл' });

    await owner.staff.assign({ userId: 'clerk', propertyId: null, roleId: cashier?.id });

    const work = (outletIds: string[], at: string | null = propertyId) =>
      manager.staff.assign({ userId: 'clerk', propertyId: at, outletIds });

    await expect(work([])).resolves.toMatchObject({ propertyId, outletIds: [] });
    await expect(work([bar.id, grill.id])).resolves.toMatchObject({ roleId: cashier?.id });
    await expect(work([bar.id])).resolves.toMatchObject({ outletIds: [bar.id] });

    // Back to more outlets, another outlet or every property is a grant.
    await expect(work([bar.id, grill.id])).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(work([grill.id])).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(work([])).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(work([bar.id], null)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });

  it('refuses a manager limited to one outlet adding POS work to a role held at others', async () => {
    const { org, owner, manager, propertyId } = await hotelWithManager();
    const bar = await owner.outlet.create({ propertyId, name: 'Бар' });
    const role = await owner.role.create({ name: 'Туслах', permissions: [PERMISSIONS.view] });

    await owner.staff.assign({ userId: 'clerk', propertyId, roleId: role.id });

    await manager.role.list();
    await withOrg(org, (tx) =>
      tx.insert(staffOutlets).values({ orgId: org, userId: 'manager', outletId: bar.id }),
    );

    const add = () =>
      manager.role.update({
        id: role.id,
        permissions: [PERMISSIONS.view, PERMISSIONS.checkView],
      });

    await expect(add()).rejects.toMatchObject({ code: 'NOT_IN_OUTLET' });
    await expect(manager.role.update({ id: role.id, name: 'Зөөгч' })).resolves.toMatchObject({
      name: 'Зөөгч',
    });

    await owner.staff.assign({ userId: 'clerk', propertyId, outletIds: [bar.id] });
    await expect(add()).resolves.toMatchObject({ id: role.id });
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
