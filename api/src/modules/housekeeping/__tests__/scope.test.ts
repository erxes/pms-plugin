import { type AnyProcedure, call } from '@orpc/server';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { router } from '#/router.ts';
import { estate } from '#/test/estate.ts';
import { addMember } from '#/test/fake-team.ts';
import { clientAs, givePmsRole, hotel, memberAs, newOrg } from '#/test/helpers.ts';

const CLEANS = [PERMISSIONS.housekeepingWork];

const refused = (propertyId: string | null) => ({
  defined: true,
  code: 'PROPERTY_ACCESS',
  data: { propertyId },
});

describe('housekeeping scoped to a property', () => {
  it('housekeeping.mine shows only the selected property’s tasks', async () => {
    const { org, owner, a, b } = await estate();
    const ownerId = `owner-${org}`;
    const roomA = a.rooms[0]?.id ?? '';
    const roomB = b.rooms[0]?.id ?? '';

    await owner.housekeeping.create({ roomId: roomA, assigneeId: ownerId });
    await owner.housekeeping.create({ roomId: roomB, assigneeId: ownerId });

    const { items } = await owner.housekeeping.mine({ propertyId: a.property.id });

    expect(items.map((task) => task.roomId)).toEqual([roomA]);
    await expect(owner.housekeeping.mine({ propertyId: b.property.id })).resolves.toMatchObject({
      items: [{ roomId: roomB }],
    });
    await expect(a.staff.housekeeping.mine({ propertyId: b.property.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
  });

  it('a list of tasks needs its property', async () => {
    const { org, owner, a, b } = await estate();
    const member = memberAs(org, undefined, `owner-${org}`, 'owner');

    await owner.housekeeping.create({ roomId: a.rooms[0]?.id ?? '' });
    await owner.housekeeping.create({ roomId: b.rooms[0]?.id ?? '' });

    for (const procedure of [router.housekeeping.list, router.housekeeping.mine]) {
      const scoped: AnyProcedure = procedure;

      await expect(call(scoped, {}, { context: { member } })).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      });
    }

    await expect(owner.housekeeping.list({ propertyId: a.property.id })).resolves.toMatchObject({
      items: [{ propertyId: a.property.id }],
      totalCount: 1,
    });
    await expect(a.staff.housekeeping.list({ propertyId: b.property.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
  });

  it('completing an A task leaves B’s room status unchanged', async () => {
    const { owner, a, b } = await estate();
    const roomA = a.rooms[0]?.id ?? '';
    const roomB = b.rooms[0]?.id ?? '';

    await owner.room.setStatus({ id: roomA, status: 'vacant_dirty' });
    await owner.room.setStatus({ id: roomB, status: 'vacant_dirty' });

    const taskA = await owner.housekeeping.create({ roomId: roomA, type: 'checkout' });
    const taskB = await owner.housekeeping.create({ roomId: roomB, type: 'checkout' });

    await a.staff.housekeeping.complete({ id: taskA.id, propertyId: a.property.id });

    expect((await owner.room.get({ id: roomA })).status).not.toBe('vacant_dirty');
    expect((await owner.room.get({ id: roomB })).status).toBe('vacant_dirty');

    await expect(a.staff.housekeeping.complete({ id: taskB.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(
      owner.housekeeping.complete({ id: taskB.id, propertyId: a.property.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'task' } });
    await expect(owner.housekeeping.get({ id: taskB.id })).resolves.toMatchObject({
      status: 'open',
    });
    expect((await owner.room.get({ id: roomB })).status).toBe('vacant_dirty');
  });

  it('a task is made and given only within its room’s property', async () => {
    const { org, owner, a, b } = await estate();
    const roomA = a.rooms[0]?.id ?? '';
    const roomB = b.rooms[0]?.id ?? '';

    addMember(org, a.staffId, 'member', true, CLEANS);
    await givePmsRole(org, a.staffId, CLEANS);
    addMember(org, b.staffId, 'member', true, CLEANS);
    await givePmsRole(org, b.staffId, CLEANS);

    await expect(a.staff.housekeeping.create({ roomId: roomB })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(
      owner.housekeeping.create({ roomId: roomB, propertyId: a.property.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'room' } });
    await expect(
      owner.housekeeping.create({ roomId: roomA, assigneeId: b.staffId }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY', data: { field: 'assigneeId' } });

    const task = await owner.housekeeping.create({ roomId: roomA, assigneeId: a.staffId });

    await expect(
      owner.housekeeping.assign({ id: task.id, assigneeId: b.staffId }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY', data: { field: 'assigneeId' } });
    await expect(owner.housekeeping.get({ id: task.id })).resolves.toMatchObject({
      assigneeId: a.staffId,
    });
    await expect(
      owner.housekeeping.reportIssue({
        id: task.id,
        description: 'Leak',
        propertyId: b.property.id,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'task' } });
  });

  it('a task goes only to someone who may open its property', async () => {
    const { org, owner, a, b } = await estate();
    const roomId = a.rooms[0]?.id ?? '';
    const loose = `loose-${org}`;
    const roaming = `roaming-${org}`;
    const admin = `admin-${org}`;

    addMember(org, loose, 'housekeeper', true, CLEANS);
    // The loose member works in the other hotel only.
    await owner.staff.assign({ userId: loose, propertyId: b.property.id });
    await givePmsRole(org, loose, CLEANS);
    addMember(org, roaming, 'concierge', true, [PERMISSIONS.propertyAll, ...CLEANS]);
    await givePmsRole(org, roaming, [PERMISSIONS.propertyAll, ...CLEANS]);
    addMember(org, admin, 'admin');

    await expect(owner.housekeeping.create({ roomId, assigneeId: loose })).rejects.toMatchObject({
      code: 'WRONG_PROPERTY',
      data: { field: 'assigneeId' },
    });

    const task = await owner.housekeeping.create({ roomId, assigneeId: roaming });

    await expect(
      owner.housekeeping.assign({ id: task.id, assigneeId: loose }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY', data: { field: 'assigneeId' } });
    await expect(
      owner.housekeeping.assign({ id: task.id, assigneeId: admin }),
    ).resolves.toMatchObject({ assigneeId: admin });
  });

  it('in a one-property organisation anyone who cleans may be given a task', async () => {
    const org = newOrg();
    const manager = clientAs(org);
    const place = await hotel(manager, 1);
    const loose = `loose-${org}`;

    addMember(org, loose, 'housekeeper', true, CLEANS);
    await givePmsRole(org, loose, CLEANS);

    await expect(
      manager.housekeeping.create({ roomId: place.rooms[0]?.id ?? '', assigneeId: loose }),
    ).resolves.toMatchObject({ assigneeId: loose });
  });

  it('a task goes only to an active member whose role cleans', async () => {
    const org = newOrg();
    const manager = clientAs(org);
    const place = await hotel(manager, 1);
    const roomId = place.rooms[0]?.id ?? '';
    const notQualified = { code: 'NOT_QUALIFIED', data: { field: 'assigneeId' } };

    addMember(org, 'cashier', 'member', true, [PERMISSIONS.folioView]);
    await givePmsRole(org, 'cashier', [PERMISSIONS.folioView]);
    addMember(org, 'gone', 'member', false, CLEANS);
    await givePmsRole(org, 'gone', CLEANS);
    addMember(org, 'cleaner', 'member', true, CLEANS);
    await givePmsRole(org, 'cleaner', CLEANS);

    for (const assigneeId of ['cashier', 'gone', 'nobody']) {
      await expect(manager.housekeeping.create({ roomId, assigneeId })).rejects.toMatchObject(
        notQualified,
      );
    }

    const task = await manager.housekeeping.create({ roomId, assigneeId: 'cleaner' });

    await expect(
      manager.housekeeping.assign({ id: task.id, assigneeId: 'cashier' }),
    ).rejects.toMatchObject(notQualified);
    await expect(
      manager.housekeeping.assignMany({
        propertyId: place.property.id,
        ids: [task.id],
        assigneeId: 'cashier',
      }),
    ).rejects.toMatchObject(notQualified);
  });
});
