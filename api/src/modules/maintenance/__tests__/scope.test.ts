import { type AnyProcedure, call } from '@orpc/server';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { router } from '#/router.ts';
import { estate } from '#/test/estate.ts';
import { addMember } from '#/test/fake-team.ts';
import { clientAs, givePmsRole, hotel, memberAs, newOrg } from '#/test/helpers.ts';

const REPAIRS = [PERMISSIONS.maintenanceWork];

const refused = (propertyId: string | null) => ({
  defined: true,
  code: 'PROPERTY_ACCESS',
  data: { propertyId },
});

describe('maintenance scoped to a property', () => {
  it('maintenance.create with a Property B room is refused', async () => {
    const { owner, a, b } = await estate();

    await expect(
      owner.maintenance.create({
        propertyId: a.property.id,
        roomId: b.rooms[0]?.id,
        description: 'Leaking tap',
      }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY', data: { field: 'roomId' } });
    await expect(
      a.staff.maintenance.create({ propertyId: b.property.id, description: 'Boiler' }),
    ).rejects.toMatchObject(refused(b.property.id));
    await expect(owner.maintenance.list({ propertyId: b.property.id })).resolves.toMatchObject({
      items: [],
      totalCount: 0,
    });
  });

  it('an order is given only to someone who works in its property', async () => {
    const { org, owner, a, b } = await estate();
    const order = { propertyId: a.property.id, description: 'Broken lamp' };

    addMember(org, a.staffId, 'member', true, REPAIRS);
    await givePmsRole(org, a.staffId, REPAIRS);
    addMember(org, b.staffId, 'member', true, REPAIRS);
    await givePmsRole(org, b.staffId, REPAIRS);

    await expect(
      owner.maintenance.create({ ...order, assigneeId: b.staffId }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY', data: { field: 'assigneeId' } });

    const made = await owner.maintenance.create({ ...order, assigneeId: a.staffId });

    await expect(
      owner.maintenance.update({ id: made.id, assigneeId: b.staffId }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY', data: { field: 'assigneeId' } });
    await expect(owner.maintenance.get({ id: made.id })).resolves.toMatchObject({
      assigneeId: a.staffId,
    });
  });

  it('an order goes only to someone who may open its property', async () => {
    const { org, owner, a, b } = await estate();
    const order = { propertyId: a.property.id, description: 'Broken lamp' };
    const loose = `loose-${org}`;
    const roaming = `roaming-${org}`;

    addMember(org, loose, 'engineer', true, REPAIRS);
    // The loose member works in the other hotel only.
    await owner.staff.assign({ userId: loose, propertyId: b.property.id });
    await givePmsRole(org, loose, REPAIRS);
    addMember(org, roaming, 'engineer', true, [PERMISSIONS.propertyAll, ...REPAIRS]);
    await givePmsRole(org, roaming, [PERMISSIONS.propertyAll, ...REPAIRS]);

    await expect(owner.maintenance.create({ ...order, assigneeId: loose })).rejects.toMatchObject({
      code: 'WRONG_PROPERTY',
      data: { field: 'assigneeId' },
    });

    const made = await owner.maintenance.create({ ...order, assigneeId: roaming });

    await expect(
      owner.maintenance.update({ id: made.id, assigneeId: loose }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY', data: { field: 'assigneeId' } });
  });

  it('an order goes only to an active member whose role repairs', async () => {
    const org = newOrg();
    const manager = clientAs(org);
    const place = await hotel(manager, 1);
    const order = { propertyId: place.property.id, description: 'Broken lamp' };
    const notQualified = { code: 'NOT_QUALIFIED', data: { field: 'assigneeId' } };

    addMember(org, 'cleaner', 'member', true, [PERMISSIONS.housekeepingWork]);
    await givePmsRole(org, 'cleaner', [PERMISSIONS.housekeepingWork]);
    addMember(org, 'gone', 'member', false, REPAIRS);
    await givePmsRole(org, 'gone', REPAIRS);
    addMember(org, 'technician', 'member', true, REPAIRS);
    await givePmsRole(org, 'technician', REPAIRS);

    for (const assigneeId of ['cleaner', 'gone', 'nobody']) {
      await expect(manager.maintenance.create({ ...order, assigneeId })).rejects.toMatchObject(
        notQualified,
      );
    }

    const made = await manager.maintenance.create({ ...order, assigneeId: 'technician' });

    await expect(
      manager.maintenance.update({ id: made.id, assigneeId: 'cleaner' }),
    ).rejects.toMatchObject(notQualified);
  });

  it('an order of Property B is out of reach from Property A', async () => {
    const { org, owner, a, b } = await estate();
    const member = memberAs(org, undefined, `owner-${org}`, 'owner');

    const ofB = await owner.maintenance.create({
      propertyId: b.property.id,
      description: 'Broken window',
    });

    await expect(a.staff.maintenance.start({ id: ofB.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(a.staff.maintenance.get({ id: ofB.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(
      owner.maintenance.cancel({ id: ofB.id, propertyId: a.property.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'maintenance_order' } });
    await expect(b.staff.maintenance.get({ id: ofB.id })).resolves.toMatchObject({
      status: 'open',
    });

    const scoped: AnyProcedure = router.maintenance.list;

    await expect(call(scoped, {}, { context: { member } })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(a.staff.maintenance.list({ propertyId: b.property.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
  });
});
