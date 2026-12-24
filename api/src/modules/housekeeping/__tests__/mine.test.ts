import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { addMember } from '#/test/fake-team.ts';
import { clientAs, givePmsRole, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

const roomsOf = (items: { roomNumber: string }[]) => items.map((item) => item.roomNumber);

describe('my rooms', () => {
  it('lists my work and open tasks nobody has, urgent first, then today’s arrivals', async () => {
    const org = newOrg();
    const manager = clientAs(org);
    const place = await hotel(manager, 5);
    const [quiet, arriving, urgent, theirs, later] = place.rooms.map((room) => room.id);
    const cleaner = `cleaner-${org}`;
    const me = clientAs(org, [PERMISSIONS.housekeepingWork], cleaner);

    addMember(org, cleaner, 'member', true, [PERMISSIONS.housekeepingWork]);
    await givePmsRole(org, cleaner, [PERMISSIONS.housekeepingWork]);
    addMember(org, `other-${org}`, 'member', true, [PERMISSIONS.housekeepingWork]);
    await givePmsRole(org, `other-${org}`, [PERMISSIONS.housekeepingWork]);

    await manager.room.block({ roomId: urgent ?? '', reason: 'Broken sink' });
    await manager.housekeeping.create({ roomId: quiet ?? '', type: 'stayover' });
    await manager.housekeeping.create({ roomId: arriving ?? '', type: 'stayover' });
    await manager.housekeeping.create({
      roomId: urgent ?? '',
      priority: 'urgent',
      assigneeId: cleaner,
    });
    await manager.housekeeping.create({ roomId: theirs ?? '', assigneeId: `other-${org}` });
    await manager.housekeeping.create({
      roomId: later ?? '',
      dueAt: new Date(Date.now() + 3 * 86_400_000),
    });
    await manager.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: arriving,
      guests: [guest],
      confirm: true,
    });

    const { items } = await me.housekeeping.mine({ propertyId: place.property.id });

    expect(roomsOf(items)).toEqual(['103', '102', '101']);
    expect(items.map((item) => item.arrivingToday)).toEqual([false, true, false]);
    expect(items[0]?.roomTypeName).toBe('Standard');
    expect(items[0]?.roomState).toBe('out_of_order');
    const page = await me.housekeeping.mine({ propertyId: place.property.id, limit: 1 });

    const next = await me.housekeeping.mine({
      propertyId: place.property.id,
      cursor: page.nextCursor ?? '',
      limit: 2,
    });

    expect(roomsOf(next.items)).toEqual(['102', '101']);
    expect(next.nextCursor).toBeNull();
  });

  it('shows rooms to inspect only to inspectors, and nothing to another organization', async () => {
    const org = newOrg();
    const manager = clientAs(org);
    const place = await hotel(manager, 1);
    const task = await manager.housekeeping.create({ roomId: place.rooms[0]?.id ?? '' });

    await manager.settings.update({ propertyId: place.property.id, requireInspection: true });
    await manager.housekeeping.complete({ id: task.id });

    const inspector = clientAs(org, [PERMISSIONS.housekeepingInspect], `inspector-${org}`);
    const worker = clientAs(org, [PERMISSIONS.housekeepingWork], `worker-${org}`);

    await expect(
      inspector.housekeeping.mine({ propertyId: place.property.id }),
    ).resolves.toMatchObject({
      items: [{ id: task.id, status: 'awaiting_inspection' }],
    });
    await expect(
      worker.housekeeping.mine({ propertyId: place.property.id }),
    ).resolves.toMatchObject({ items: [] });
    await expect(
      clientAs(newOrg()).housekeeping.mine({ propertyId: place.property.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'property' } });
    await expect(
      clientAs(org, [PERMISSIONS.housekeepingView]).housekeeping.mine({
        propertyId: place.property.id,
      }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });

  it('copies the room type’s cleaning checklist onto a new task, to tick off when done', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const roomId = place.rooms[0]?.id ?? '';

    await expect(
      client.roomType.update({
        id: place.roomType.id,
        cleaningChecklist: ['Change sheets', 'Restock minibar'],
      }),
    ).resolves.toMatchObject({ cleaningChecklist: ['Change sheets', 'Restock minibar'] });

    const task = await client.housekeeping.create({ roomId });

    expect(task.checklist).toEqual([
      { label: 'Change sheets', done: false },
      { label: 'Restock minibar', done: false },
    ]);

    await expect(
      client.housekeeping.complete({
        id: task.id,
        checklist: task.checklist.map((line) => ({ ...line, done: true })),
      }),
    ).resolves.toMatchObject({ checklist: [{ done: true }, { done: true }] });

    const own = await client.housekeeping.create({ roomId, checklist: [] });

    expect(own.checklist).toEqual([]);
  });
});
