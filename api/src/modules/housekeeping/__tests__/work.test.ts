import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { addMember } from '#/test/fake-team.ts';
import {
  auditOf,
  type Client,
  clientAs,
  daysFromNow,
  eventsOf,
  givePmsRole,
  guest,
  hotel,
  newOrg,
  stayOf,
} from '#/test/helpers.ts';

const statusOf = async (client: Client, id: string) => (await client.room.get({ id })).status;

const cleanOnce = async (client: Client, roomId: string) => {
  const task = await client.housekeeping.create({ roomId, type: 'touch_up' });

  return client.housekeeping.complete({ id: task.id });
};

describe('cleaning work', () => {
  it('publishes an assignment once and updates priority or clears the assignee quietly', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const task = await client.housekeeping.create({ roomId: place.rooms[0]?.id ?? '' });
    const assigneeId = `cleaner-${org}`;

    addMember(org, assigneeId, 'member', true, [PERMISSIONS.housekeepingWork]);
    await givePmsRole(org, assigneeId, [PERMISSIONS.housekeepingWork]);

    await client.housekeeping.assign({ id: task.id, assigneeId });
    await expect(
      client.housekeeping.assign({ id: task.id, assigneeId, priority: 'high' }),
    ).resolves.toMatchObject({ assigneeId, priority: 'high' });
    await clientAs(org, undefined, assigneeId).housekeeping.start({ id: task.id });
    await expect(
      client.housekeeping.assign({ id: task.id, assigneeId: null }),
    ).resolves.toMatchObject({ assigneeId: null });
    await client.housekeeping.cancel({ id: task.id });
    await expect(client.housekeeping.assign({ id: task.id, assigneeId })).rejects.toMatchObject({
      code: 'WRONG_STATUS',
    });
    await expect(client.housekeeping.cancel({ id: task.id })).rejects.toMatchObject({
      code: 'WRONG_STATUS',
    });

    const assignments = (await eventsOf(org)).filter(
      (event) => event.type === 'pms.housekeeping.task_assigned',
    );

    expect(assignments).toMatchObject([
      {
        entity_type: 'pms.housekeeping_task',
        entity_id: task.id,
        summary: 'Housekeeping task assigned',
        payload: { taskId: task.id, assigneeId },
      },
    ]);
  });

  it('leaves an inspected room inspected when a touch-up is done', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const roomId = place.rooms[0]?.id ?? '';

    await client.room.setStatus({ id: roomId, status: 'inspected' });
    await cleanOnce(client, roomId);

    expect(await statusOf(client, roomId)).toBe('inspected');
  });

  it('cleans a dirty room, and never a room a guest has taken since', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);
    const [dirty, taken] = place.rooms.map((room) => room.id);

    await client.room.setStatus({ id: dirty ?? '', status: 'vacant_dirty' });

    const pending = await client.housekeeping.create({ roomId: taken ?? '', type: 'stayover' });

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: taken,
      guests: [guest],
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: reservation.id });
    await client.housekeeping.complete({ id: pending.id });
    await cleanOnce(client, dirty ?? '');

    expect(await statusOf(client, taken ?? '')).toBe('occupied');
    expect(await statusOf(client, dirty ?? '')).toBe('vacant_clean');
  });

  it('does not dirty a room cleaned again since, when an old task is reopened', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const roomId = place.rooms[0]?.id ?? '';

    await client.room.setStatus({ id: roomId, status: 'vacant_dirty' });

    const old = await cleanOnce(client, roomId);

    await client.room.setStatus({ id: roomId, status: 'vacant_dirty' });

    const latest = await cleanOnce(client, roomId);

    await client.housekeeping.reopen({ id: old.id });

    expect(await statusOf(client, roomId)).toBe('vacant_clean');

    await client.housekeeping.reopen({ id: latest.id });

    expect(await statusOf(client, roomId)).toBe('vacant_dirty');
  });

  it('names whoever did the work, and keeps each step on record', async () => {
    const org = newOrg();
    const manager = clientAs(org);
    const cleaner = clientAs(org, undefined, `cleaner-${org}`);
    const place = await hotel(manager, 1);
    const roomId = place.rooms[0]?.id ?? '';
    addMember(org, `other-${org}`, 'member', true, [PERMISSIONS.housekeepingWork]);
    await givePmsRole(org, `other-${org}`, [PERMISSIONS.housekeepingWork]);

    const task = await manager.housekeeping.create({ roomId, assigneeId: `other-${org}` });

    await expect(cleaner.housekeeping.start({ id: task.id })).resolves.toMatchObject({
      assigneeId: `cleaner-${org}`,
    });
    await expect(manager.housekeeping.complete({ id: task.id })).resolves.toMatchObject({
      assigneeId: `user-${org}`,
    });

    await manager.housekeeping.reopen({ id: task.id });
    await manager.housekeeping.cancel({ id: task.id });

    const steps = (await auditOf(org))
      .filter(({ target_id: id }) => id === task.id)
      .map(({ action }) => action);

    expect(steps).toEqual([
      'pms.housekeeping.task_started',
      'pms.housekeeping.task_reopened',
      'pms.housekeeping.task_cancelled',
    ]);
  });

  it('averages only cleaning whose start is known', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const roomId = place.rooms[0]?.id ?? '';

    // Two one-tap completions, and one job started half an hour before it was done.
    await cleanOnce(client, roomId);
    await cleanOnce(client, roomId);

    const period = { propertyId: place.property.id, from: daysFromNow(-1), to: daysFromNow(1) };

    await expect(client.report.summary(period)).resolves.toMatchObject({
      housekeeping: { done: 2, averageMinutes: null },
    });

    const timed = await client.housekeeping.create({ roomId });

    await client.housekeeping.start({ id: timed.id });
    await withOrg(org, (tx) =>
      tx.execute(
        sql`update pms_housekeeping_tasks set started_at = now() - interval '30 minutes' where id = ${timed.id}`,
      ),
    );
    await client.housekeeping.complete({ id: timed.id });

    await expect(client.report.summary(period)).resolves.toMatchObject({
      housekeeping: { done: 3, averageMinutes: 30 },
    });
  });
});
