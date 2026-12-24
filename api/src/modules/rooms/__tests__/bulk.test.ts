import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { addDays } from '#/lib/dates.ts';
import { addMember } from '#/test/fake-team.ts';
import { clientAs, givePmsRole, guest, hotel, newOrg } from '#/test/helpers.ts';

const today = new Date().toISOString().slice(0, 10);

const ids = (place: Awaited<ReturnType<typeof hotel>>) => place.rooms.map((room) => room.id);

describe('acting on many rooms at once', () => {
  it('sets the vacant rooms and names the occupied one it skipped', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 3);
    const [first, second, third] = ids(place);

    await client.reservation.import({
      externalReference: 'in-house',
      propertyId: place.property.id,
      roomTypeId: place.roomType.id,
      ratePlanId: place.plan.id,
      roomId: first ?? null,
      checkIn: addDays(today, -1),
      checkOut: addDays(today, 2),
      status: 'checked_in',
      totalAmount: 200_000,
      createdAt: `${addDays(today, -2)}T09:00:00Z`,
      confirmedAt: `${addDays(today, -2)}T09:00:00Z`,
      checkedInAt: `${addDays(today, -1)}T14:00:00Z`,
      checkedOutAt: null,
      guests: [guest],
    });

    await expect(
      client.room.setStatusMany({
        propertyId: place.property.id,
        ids: [first ?? '', second ?? '', third ?? ''],
        status: 'vacant_dirty',
      }),
    ).resolves.toEqual({
      updated: [second ?? '', third ?? ''].toSorted((a, b) => a.localeCompare(b)),
      skipped: [{ id: first, number: '101', reason: 'ROOM_OCCUPIED' }],
    });
    await expect(client.room.get({ id: second ?? '' })).resolves.toMatchObject({
      status: 'vacant_dirty',
    });
    await expect(
      client.room.removeMany({ propertyId: place.property.id, ids: ids(place) }),
    ).rejects.toMatchObject({ code: 'ROOM_OCCUPIED' });
    await expect(client.room.get({ id: second ?? '' })).resolves.toMatchObject({
      archivedAt: null,
    });
  });

  it('deletes many rooms in one change', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 3);

    await expect(
      client.room.removeMany({ propertyId: place.property.id, ids: ids(place) }),
    ).resolves.toEqual({ deleted: 3, archived: 0 });
    expect((await client.room.list({ propertyId: place.property.id })).items).toEqual([]);
  });

  it('refuses a room of another property and changes none', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const here = await hotel(client);
    const there = await hotel(client);
    const mixed = [...ids(here), ...ids(there).slice(0, 1)];

    await expect(
      client.room.removeMany({ propertyId: here.property.id, ids: mixed }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      client.room.setStatusMany({ propertyId: here.property.id, ids: mixed, status: 'inspected' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await client.room.list({ propertyId: here.property.id })).items).toHaveLength(2);
    await expect(
      clientAs(org, ['pms.property.view']).room.removeMany({
        propertyId: here.property.id,
        ids: ids(here),
      }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });

  it("deletes many of a property's restrictions, and only its own", async () => {
    const client = clientAs(newOrg());
    const here = await hotel(client);
    const there = await hotel(client);

    const restrict = (propertyId: string, from: number) =>
      client.restriction.create({
        propertyId,
        dateFrom: addDays(today, from),
        dateTo: addDays(today, from + 1),
        stopSell: true,
      });

    const a = await restrict(here.property.id, 10);
    const b = await restrict(here.property.id, 20);
    const other = await restrict(there.property.id, 10);

    await expect(
      client.restriction.removeMany({ propertyId: here.property.id, ids: [a.id, other.id] }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(client.restriction.get({ id: a.id })).resolves.toMatchObject({ id: a.id });
    await expect(
      client.restriction.removeMany({ propertyId: here.property.id, ids: [a.id, b.id] }),
    ).resolves.toEqual({ deleted: 2 });
    await expect(client.restriction.get({ id: b.id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(client.restriction.get({ id: other.id })).resolves.toMatchObject({ id: other.id });
  });

  it("assigns and cancels many of a property's housekeeping tasks", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);

    addMember(org, `maid-${org}`, 'member', true, [PERMISSIONS.housekeepingWork]);
    await givePmsRole(org, `maid-${org}`, [PERMISSIONS.housekeepingWork]);

    const tasks = await Promise.all(
      ids(place).map((roomId) => client.housekeeping.create({ roomId, type: 'deep_clean' })),
    );

    const taskIds = tasks.map((task) => task.id);

    await expect(
      client.housekeeping.assignMany({
        propertyId: place.property.id,
        ids: taskIds,
        assigneeId: `maid-${org}`,
      }),
    ).resolves.toEqual({ ids: taskIds.toSorted() });
    await expect(client.housekeeping.get({ id: taskIds[0] ?? '' })).resolves.toMatchObject({
      assigneeId: `maid-${org}`,
    });
    await expect(
      client.housekeeping.cancelMany({ propertyId: place.property.id, ids: taskIds }),
    ).resolves.toEqual({ ids: taskIds.toSorted() });
    await expect(
      client.housekeeping.cancelMany({ propertyId: place.property.id, ids: taskIds }),
    ).rejects.toMatchObject({ code: 'WRONG_STATUS' });
  });
});
