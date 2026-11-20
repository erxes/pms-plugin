import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vite-plus/test';
import { REMIND_JOB } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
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

const stateOf = async (client: Client, id: string) => (await client.room.get({ id })).state;

const statusChanges = async (org: string) =>
  (await eventsOf(org))
    .filter(({ type }) => type === 'pms.room.status_changed')
    .map(({ payload }) => ({ from: payload.from, to: payload.to }));

/** Moves a block's dates in the database, as if days had passed since it was made. */
const redate = (org: string, id: string, from: number, to: number | null) =>
  withOrg(org, (tx) =>
    tx.execute(
      sql`update pms_room_blocks set from_date = ${daysFromNow(from)}, to_date = ${to === null ? null : daysFromNow(to)} where id = ${id}`,
    ),
  );

describe('room blocks', () => {
  it('keeps a room out of order while a second block still holds it', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const roomId = place.rooms[0]?.id ?? '';

    await client.room.setStatus({ id: roomId, status: 'vacant_clean' });

    const first = await client.room.block({ roomId, reason: 'Boiler' });
    const second = await client.room.block({ roomId, reason: 'Paint' });

    await client.room.unblock({ id: first.id });

    expect(await stateOf(client, roomId)).toBe('out_of_order');
    expect((await client.room.get({ id: roomId })).status).toBe('vacant_clean');
    // One change out of order, none back: the second block said nothing new.
    expect(await statusChanges(org)).toEqual([{ from: 'vacant_clean', to: 'out_of_order' }]);

    await expect(client.room.unblock({ id: second.id })).resolves.toMatchObject({
      toDate: daysFromNow(0),
    });

    expect(await stateOf(client, roomId)).toBe('vacant_dirty');
  });

  it('tells a repair its room was given back by hand, so it can be taken again', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const roomId = place.rooms[0]?.id ?? '';

    const order = await client.maintenance.create({
      propertyId: place.property.id,
      roomId,
      description: 'Replace the boiler',
      outOfOrder: true,
    });

    const { items } = await client.room.blocks({ propertyId: place.property.id });

    await client.room.unblock({ id: items[0]?.id ?? '' });

    await expect(client.maintenance.get({ id: order.id })).resolves.toMatchObject({
      outOfOrder: false,
    });

    await client.maintenance.setOutOfOrder({ id: order.id, outOfOrder: true });

    expect(await stateOf(client, roomId)).toBe('out_of_order');
  });

  it('announces a block planned ahead on the day it starts, once', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const roomId = place.rooms[0]?.id ?? '';

    const block = await client.room.block({
      roomId,
      fromDate: daysFromNow(3),
      toDate: daysFromNow(5),
      reason: 'Paint',
    });

    expect(await runJob(org, REMIND_JOB)).toBe(204);
    expect(await statusChanges(org)).toEqual([]);

    await redate(org, block.id, 0, 2);

    expect(await runJob(org, REMIND_JOB)).toBe(204);
    expect(await runJob(org, REMIND_JOB)).toBe(204);
    expect(await statusChanges(org)).toEqual([{ from: 'vacant_clean', to: 'out_of_order' }]);
  });

  it('cancels tomorrow’s block without dirtying the room or hiding another room’s block', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const roomId = place.rooms[0]?.id ?? '';
    const otherId = place.rooms[1]?.id ?? '';
    const fromDate = daysFromNow(1);

    const planned = await client.room.block({
      roomId,
      fromDate,
      toDate: daysFromNow(3),
      reason: 'Paint',
    });

    const active = await client.room.block({ roomId: otherId, reason: 'Boiler' });
    const propertyId = place.property.id;

    await expect(client.room.blocks({ propertyId, roomId })).resolves.toMatchObject({
      items: [{ id: planned.id, roomId, roomNumber: '101', fromDate }],
    });
    const released = await client.room.unblock({ id: planned.id });

    expect(released.toDate).toBe(fromDate);
    expect(released.releasedAt).toBeInstanceOf(Date);
    expect(released.releasedBy).toBe(`user-${org}`);
    await expect(client.room.unblock({ id: planned.id })).resolves.toEqual(released);
    expect(await stateOf(client, roomId)).toBe('vacant_clean');
    expect(await statusChanges(org)).toEqual([{ from: 'vacant_clean', to: 'out_of_order' }]);
    await expect(client.room.blocks({ propertyId })).resolves.toMatchObject({
      items: [{ id: active.id, roomNumber: '102' }],
    });
    await expect(client.room.blocks({ propertyId, roomId, open: false })).resolves.toMatchObject({
      items: [released],
    });
  });

  it('refuses a block that ends on its start date, and gives the room back when a block ends today', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const roomId = place.rooms[0]?.id ?? '';
    const today = daysFromNow(0);

    await expect(
      client.room.block({ roomId, fromDate: today, toDate: today, reason: 'Invalid dates' }),
    ).rejects.toMatchObject({ code: 'ENDS_BEFORE_START' });
    await expect(client.room.blocks({ propertyId: place.property.id })).resolves.toEqual({
      items: [],
    });

    const block = await client.room.block({ roomId, reason: 'Paint' });

    await redate(org, block.id, -1, 0);
    await client.room.unblock({ id: block.id });

    expect(await stateOf(client, roomId)).toBe('vacant_dirty');
    expect(await statusChanges(org)).toEqual([
      { from: 'vacant_clean', to: 'out_of_order' },
      { from: 'vacant_clean', to: 'vacant_dirty' },
    ]);
  });

  it('keeps a guest checked in when the desk withdraws a maintenance block after their planned departure', async () => {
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

    // The block's start arrives while the guest is still checked in.
    await redate(org, block.id, 0, 2);
    await client.room.unblock({ id: block.id });

    await expect(client.room.get({ id: roomId })).resolves.toMatchObject({
      status: 'occupied',
      state: 'occupied',
    });
    await expect(client.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      status: 'checked_in',
    });
  });

  it('gives a room back dirty when its block runs out, and when a late repair is closed', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);
    const [dated, repaired] = place.rooms.map((room) => room.id);

    await client.room.setStatus({ id: dated ?? '', status: 'inspected' });
    await client.room.setStatus({ id: repaired ?? '', status: 'inspected' });

    const block = await client.room.block({ roomId: dated ?? '', reason: 'Paint' });

    const order = await client.maintenance.create({
      propertyId: place.property.id,
      roomId: repaired,
      description: 'Replace the boiler',
      outOfOrder: true,
    });

    const { items } = await client.room.blocks({ propertyId: place.property.id });
    const repairBlock = items.find((item) => item.maintenanceOrderId === order.id);

    // Both ended yesterday: the dated block is left to the clock, the repair is closed late.
    await redate(org, block.id, -3, -1);
    await redate(org, repairBlock?.id ?? '', -3, -1);
    await client.maintenance.start({ id: order.id });
    await client.maintenance.complete({ id: order.id });
    await client.maintenance.close({ id: order.id });

    expect((await client.room.get({ id: repaired ?? '' })).status).toBe('vacant_dirty');

    expect(await runJob(org, REMIND_JOB)).toBe(204);

    expect((await client.room.get({ id: dated ?? '' })).status).toBe('vacant_dirty');
    await expect(
      client.room.blocks({ propertyId: place.property.id }).then((open) => open.items),
    ).resolves.toEqual([]);
  });
});
