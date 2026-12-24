import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { estate } from '#/test/estate.ts';
import { addMember } from '#/test/fake-team.ts';
import { inOrder } from '#/lib/sequence.ts';
import { clientAs, givePmsRole, roleOf, staffIn } from '#/test/helpers.ts';

const idsOf = ({ items }: { items: { id: string }[] }) => items.map(({ id }) => id).toSorted();

describe('colleagues as staff see them', () => {
  it('a housekeeper reads the names of the members who work in property management', async () => {
    const { org, owner, a } = await estate();
    const maid = `maid-${org}`;

    addMember(org, maid, 'member', true, roleOf('housekeeper'));
    addMember(org, `desk-${org}`, 'member', true, roleOf('front_desk'));
    addMember(org, `sales-${org}`, 'member', true, ['contacts.view']);
    addMember(org, `gone-${org}`, 'member', false, roleOf('front_desk'));

    // PMS gives the rights: the housekeeper and both desk members work in property a.
    await inOrder([maid, `desk-${org}`, `gone-${org}`], async (userId) => {
      await owner.staff.assign({ userId, propertyId: a.property.id });
    });
    await givePmsRole(org, `desk-${org}`, roleOf('front_desk'));
    await givePmsRole(org, `gone-${org}`, roleOf('front_desk'));

    const housekeeper = clientAs(org, roleOf('housekeeper'), maid);
    const team = await housekeeper.member.list({});

    expect(idsOf(team)).toEqual([`desk-${org}`, maid, `owner-${org}`].toSorted());
    expect(team.items.find(({ id }) => id === maid)).toEqual({
      id: maid,
      fullName: `Member ${maid}`,
      username: null,
      avatarUrl: null,
      status: 'active',
    });

    // Named members come back whatever their status, so old records keep their names.
    await expect(
      housekeeper.member.list({ ids: [`gone-${org}`, `sales-${org}`] }),
    ).resolves.toMatchObject({
      items: [
        { id: `sales-${org}`, status: 'active' },
        { id: `gone-${org}`, status: 'disabled' },
      ],
    });

    // Staff of one property read them too.
    await expect(a.staff.member.list({ ids: [maid] })).resolves.toMatchObject({
      items: [{ id: maid }],
    });
  });

  it('lists only the members who may be given the work in the property', async () => {
    const { org, owner, a, b } = await estate();
    const cleans = [PERMISSIONS.housekeepingWork];

    addMember(org, a.staffId, 'member', true, cleans);
    addMember(org, b.staffId, 'member', true, cleans);
    addMember(org, `roaming-${org}`, 'member', true, [...cleans, PERMISSIONS.propertyAll]);
    addMember(org, `technician-${org}`, 'member', true, [PERMISSIONS.maintenanceWork]);
    addMember(org, `gone-${org}`, 'member', false, [...cleans, PERMISSIONS.propertyAll]);

    await owner.staff.assign({ userId: `technician-${org}`, propertyId: a.property.id });

    // PMS gives the rights, each where the member works.
    await givePmsRole(org, a.staffId, cleans);
    await givePmsRole(org, b.staffId, cleans);
    await givePmsRole(org, `roaming-${org}`, [...cleans, PERMISSIONS.propertyAll]);
    await givePmsRole(org, `technician-${org}`, [PERMISSIONS.maintenanceWork]);
    await givePmsRole(org, `gone-${org}`, [...cleans, PERMISSIONS.propertyAll]);

    // Another member of property a asks, so the cleaner keeps their role.
    const desk = await staffIn(org, a.property.id);

    await expect(
      owner.member.assignable({ propertyId: a.property.id, work: 'housekeeping' }).then(idsOf),
    ).resolves.toEqual([a.staffId, `owner-${org}`, `roaming-${org}`].toSorted());
    await expect(
      desk.member.assignable({ propertyId: a.property.id, work: 'maintenance' }).then(idsOf),
    ).resolves.toEqual([`owner-${org}`, `technician-${org}`].toSorted());
  });

  it('lists a property’s workers only to those who may open it', async () => {
    const { org, a, b } = await estate();

    await expect(
      a.staff.member.assignable({ propertyId: b.property.id, work: 'housekeeping' }),
    ).rejects.toMatchObject({ code: 'PROPERTY_ACCESS', data: { propertyId: b.property.id } });
    await expect(clientAs(org, []).member.list({})).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: PERMISSIONS.view },
    });
  });
});
