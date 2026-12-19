import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vite-plus/test';
import { REMIND_JOB } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { TASK_STATUSES } from '#/db/schema/operations.ts';
import {
  type Client,
  clientAs,
  daysFromNow,
  eventsOf,
  guest,
  hotel,
  newOrg,
  stayOf,
} from '#/test/helpers.ts';
import { JOB_TOKEN, runJob, serveApi } from '#/test/jobs.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof Sdk>()),
  verifyCoreJob: async (authorization: string | undefined, body: string) => {
    if (authorization !== `Bearer ${JOB_TOKEN}`) throw new Error('invalid signature');

    return PluginJobDelivery.parse(JSON.parse(body));
  },
}));

serveApi();

const tasksOf = async (client: Client, roomId: string) => {
  const { propertyId } = await client.room.get({ id: roomId });

  return (await client.housekeeping.list({ propertyId, roomId, statuses: [...TASK_STATUSES] }))
    .items;
};

const redate = (org: string, id: string, from: number, to: number) =>
  withOrg(org, (tx) =>
    tx.execute(
      sql`update pms_room_blocks set from_date = ${daysFromNow(from)}, to_date = ${daysFromNow(to)} where id = ${id}`,
    ),
  );

describe('cleaning after a block', () => {
  it('opens one cleaning task when a block gives its room back, and no second one while it is open', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const roomId = place.rooms[0]?.id ?? '';

    const first = await client.room.block({ roomId, reason: 'Paint' });

    await client.room.unblock({ id: first.id });
    await client.room.unblock({ id: first.id });

    const second = await client.room.block({ roomId, reason: 'Carpet' });

    await client.room.unblock({ id: second.id });

    expect(await tasksOf(client, roomId)).toMatchObject([
      { type: 'deep_clean', status: 'open', notes: 'Paint' },
    ]);
    expect(
      (await eventsOf(org)).filter(({ type }) => type === 'pms.housekeeping.task_created'),
    ).toMatchObject([{ payload: { roomId, type: 'deep_clean' } }]);
  });

  it('opens a new task once the last one is done', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const roomId = place.rooms[0]?.id ?? '';

    const first = await client.room.block({ roomId });

    await client.room.unblock({ id: first.id });

    const [task] = await tasksOf(client, roomId);

    await client.housekeeping.complete({ id: task?.id ?? '' });

    const second = await client.room.block({ roomId });

    await client.room.unblock({ id: second.id });

    expect((await tasksOf(client, roomId)).map(({ status }) => status)).toEqual(['open', 'done']);
  });

  it('opens no task for an occupied room', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const roomId = place.rooms[0]?.id ?? '';

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId,
      guests: [guest],
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: reservation.id });

    const block = await client.room.block({
      roomId,
      fromDate: daysFromNow(1),
      toDate: daysFromNow(3),
    });

    await redate(org, block.id, 0, 2);
    await client.room.unblock({ id: block.id });

    expect((await client.room.get({ id: roomId })).status).toBe('occupied');
    expect(await tasksOf(client, roomId)).toEqual([]);
  });

  it('opens a task when a repair is closed, and when the clock ends a block', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);
    const [repaired, dated] = place.rooms.map((room) => room.id ?? '');

    const order = await client.maintenance.create({
      propertyId: place.property.id,
      roomId: repaired,
      description: 'Replace the boiler',
      outOfOrder: true,
    });

    await client.maintenance.start({ id: order.id });
    await client.maintenance.complete({ id: order.id });
    await client.maintenance.close({ id: order.id });

    expect(await tasksOf(client, repaired ?? '')).toMatchObject([
      { status: 'open', notes: `${order.number}: Replace the boiler` },
    ]);

    const block = await client.room.block({ roomId: dated ?? '', reason: 'Paint' });

    await redate(org, block.id, -3, -1);

    expect(await runJob(org, REMIND_JOB)).toBe(204);
    expect(await runJob(org, REMIND_JOB)).toBe(204);

    expect(await tasksOf(client, dated ?? '')).toMatchObject([
      { status: 'open', createdBy: `user-${org}` },
    ]);
  });
});
