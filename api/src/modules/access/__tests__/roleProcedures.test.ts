import { createRouterClient } from '@orpc/server';
import { describe, expect, it } from 'vite-plus/test';
import { router } from '#/router.ts';
import { ALL, clientAs, hotel, memberAs, newOrg, staffIn } from '#/test/helpers.ts';
import { addMember } from '#/test/fake-team.ts';

const ownerOf = (org: string) => clientAs(org, ALL, `owner-${org}`, 'owner');

const presetOf = async (owner: ReturnType<typeof ownerOf>, key: string) => {
  const preset = (await owner.role.list()).items.find((role) => role.presetKey === key);

  if (!preset) throw new Error(`No ${key} preset`);

  return preset;
};

describe('PMS roles of the hotel’s own', () => {
  it('copies a preset, changes the copy and deletes it', async () => {
    const owner = ownerOf(newOrg());
    const cashier = await presetOf(owner, 'cashier');

    const copy = await owner.role.create({
      name: 'Бармен',
      permissions: [...cashier.permissions, 'pms.kitchen.work'],
    });

    expect(copy).toMatchObject({
      presetKey: null,
      name: 'Бармен',
      description: '',
      permissions: [...cashier.permissions, 'pms.kitchen.work'].toSorted(),
    });

    await expect(
      owner.role.update({ id: copy.id, description: 'Bar shift', permissions: ['pms.check.view'] }),
    ).resolves.toEqual({
      ...copy,
      description: 'Bar shift',
      permissions: ['pms.check.view'],
    });
    await expect(owner.role.remove({ id: copy.id })).resolves.toEqual({ id: copy.id });

    expect((await owner.role.list()).items.map(({ id }) => id)).not.toContain(copy.id);
  });

  it('refuses to change or delete a preset', async () => {
    const owner = ownerOf(newOrg());
    const cashier = await presetOf(owner, 'cashier');

    await expect(owner.role.update({ id: cashier.id, name: 'Касс' })).rejects.toMatchObject({
      code: 'PRESET_ROLE',
    });
    await expect(owner.role.remove({ id: cashier.id })).rejects.toMatchObject({
      code: 'PRESET_ROLE',
    });
  });

  it('refuses to delete a role a member holds, until they are taken off', async () => {
    const org = newOrg();
    const owner = ownerOf(org);
    const place = await hotel(owner);

    const role = await owner.role.create({
      name: 'Night desk',
      permissions: ['pms.property.view'],
    });

    addMember(org, 'clerk');
    await owner.staff.assign({ userId: 'clerk', propertyId: place.property.id, roleId: role.id });

    await expect(owner.role.remove({ id: role.id })).rejects.toMatchObject({
      code: 'ROLE_IN_USE',
      data: { staff: 1 },
    });

    await owner.staff.unassign({ userId: 'clerk' });

    await expect(owner.role.remove({ id: role.id })).resolves.toEqual({ id: role.id });
  });

  it('gives a member what their role grants once it changes', async () => {
    const org = newOrg();
    const owner = ownerOf(org);
    const place = await hotel(owner);
    const propertyId = place.property.id;
    const role = await owner.role.create({ name: 'Viewer', permissions: [] });

    addMember(org, 'clerk');
    await owner.staff.assign({ userId: 'clerk', propertyId, roleId: role.id });

    const clerk = createRouterClient(router, { context: { member: memberAs(org, [], 'clerk') } });

    await expect(clerk.room.list({ propertyId })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: 'pms.property.view' },
    });

    await owner.role.update({ id: role.id, permissions: ['pms.property.view'] });

    await expect(clerk.room.list({ propertyId })).resolves.toBeDefined();
  });

  it('refuses an action no role grants and an update that changes nothing', async () => {
    const owner = ownerOf(newOrg());
    const role = await owner.role.create({ name: 'Desk', permissions: [] });

    await expect(
      owner.role.create({ name: 'Everywhere', permissions: ['pms.property.all'] }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      owner.role.update({ id: role.id, permissions: ['pms.made.up'] }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    await expect(owner.role.update({ id: role.id })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('keeps each organisation’s roles its own', async () => {
    const ours = ownerOf(newOrg());
    const theirs = ownerOf(newOrg());
    const role = await ours.role.create({ name: 'Ours', permissions: [] });

    expect((await theirs.role.list()).items.map(({ id }) => id)).not.toContain(role.id);
    await expect(theirs.role.update({ id: role.id, name: 'Taken' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      data: { record: 'role' },
    });
    await expect(theirs.role.remove({ id: role.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      data: { record: 'role' },
    });
  });

  it('needs pms.property.manage in every property', async () => {
    const org = newOrg();
    const place = await hotel(ownerOf(org));
    const inOne = await staffIn(org, place.property.id);

    await expect(inOne.role.create({ name: 'Desk', permissions: [] })).rejects.toMatchObject({
      code: 'PROPERTY_ACCESS',
    });
    await expect(
      clientAs(org, ['pms.property.all']).role.create({ name: 'Desk', permissions: [] }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED', data: { permission: 'pms.property.manage' } });
  });
});
