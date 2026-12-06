import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { groups } from '#/db/schema/groups.ts';
import { depositPlan } from '#/test/booking.ts';
import {
  auditEntriesOf,
  clientAs,
  type Client,
  hotel,
  type Hotel,
  newOrg,
  NIGHT,
  stayOf,
} from '#/test/helpers.ts';

const booking = (place: Hotel, ratePlanId = place.plan.id) => ({
  ...stayOf(place, 0, 1),
  groupName: 'Choir',
  stage: 'confirm' as const,
  rooms: place.rooms.slice(0, 2).map((_, i) => ({
    roomTypeId: place.roomType.id,
    ratePlanId,
    guest: { firstName: `Singer ${i + 1}` },
  })),
});

const setUp = async (extra: { depositRequired?: number; masterFolio?: boolean } = {}) => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client, 3);
  const { groupId } = await client.reservation.createGroup({ ...booking(place), ...extra });

  return { org, client, place, group: { propertyId: place.property.id, groupId } };
};

type Group = Awaited<ReturnType<typeof setUp>>['group'];

const depositOf = async (client: Client, group: Group) =>
  (await client.reservation.getGroup(group)).deposit;

const masterOf = async (client: Client, group: Group) => {
  const { folioId } = await depositOf(client, group);

  return client.folio.get({ id: folioId ?? '' });
};

const pay = (client: Client, folioId: string | null, amount: number, key = randomUUID()) =>
  client.payment.record({ folioId: folioId ?? '', method: 'cash', amount, idempotencyKey: key });

const rowsOf = (org: string) => withOrg(org, (tx) => tx.select().from(groups));

describe('group deposits', () => {
  it('creates a group without a deposit requirement', async () => {
    const { org, client, group } = await setUp();

    await expect(depositOf(client, group)).resolves.toMatchObject({
      required: null,
      calculated: 0,
      received: 0,
      remaining: 0,
      currency: 'MNT',
      folioId: null,
    });
    expect(await rowsOf(org)).toHaveLength(0);
  });

  it('requiring a deposit records nothing', async () => {
    const { org, client, group } = await setUp({ depositRequired: 2 * NIGHT, masterFolio: false });
    const deposit = await depositOf(client, group);

    expect(deposit).toMatchObject({ required: 2 * NIGHT, received: 0, remaining: 2 * NIGHT });
    expect(deposit.folioId).not.toBeNull();
    expect((await masterOf(client, group)).payments).toHaveLength(0);
    expect(await auditEntriesOf(org)).toContainEqual(
      expect.objectContaining({
        action: 'pms.group.deposit_changed',
        targetType: 'reservation',
        changes: { depositRequired: { from: null, to: 2 * NIGHT } },
      }),
    );
  });

  it('one partial payment: 200,000 required · 75,000 received · 125,000 remaining', async () => {
    const { client, group } = await setUp({ depositRequired: 2 * NIGHT });
    const { folioId } = await depositOf(client, group);
    const key = randomUUID();

    await pay(client, folioId, 0.75 * NIGHT, key);
    const figures = { required: 2 * NIGHT, received: 0.75 * NIGHT, remaining: 1.25 * NIGHT };
    await expect(depositOf(client, group)).resolves.toMatchObject(figures);

    await pay(client, folioId, 0.75 * NIGHT, key);
    await expect(depositOf(client, group)).resolves.toMatchObject(figures);
    expect((await masterOf(client, group)).payments).toHaveLength(1);
  });

  it('rooming changes keep the deposit', async () => {
    const { client, place, group } = await setUp({ depositRequired: 2 * NIGHT });
    const { folioId } = await depositOf(client, group);
    await pay(client, folioId, 0.75 * NIGHT);
    const [first] = (await client.reservation.getGroup(group)).rooms;

    await client.reservation.setRoomingList({
      ...group,
      rooms: [
        { id: first?.id ?? '', roomId: place.rooms[0]?.id, guest: { firstName: 'Conductor' } },
      ],
    });

    const after = await client.reservation.getGroup(group);
    expect(after.rooms).toContainEqual(
      expect.objectContaining({ roomNumber: '101', guestName: 'Conductor' }),
    );
    expect(after.deposit).toMatchObject({
      required: 2 * NIGHT,
      received: 0.75 * NIGHT,
      remaining: 1.25 * NIGHT,
      folioId,
    });
    expect((await masterOf(client, group)).payments).toHaveLength(1);
  });

  it('a room-folio payment is not a group payment', async () => {
    const { client, group } = await setUp({ depositRequired: 2 * NIGHT });
    const [first] = (await client.reservation.getGroup(group)).rooms;
    const own = await client.reservation.get({ id: first?.id ?? '' });

    await pay(client, own.folio.id, NIGHT);

    await expect(depositOf(client, group)).resolves.toMatchObject({
      received: 0,
      remaining: 2 * NIGHT,
    });
  });

  it('refund lowers received', async () => {
    const { client, group } = await setUp({ depositRequired: 2 * NIGHT });
    const { folioId } = await depositOf(client, group);
    const payment = await pay(client, folioId, 0.75 * NIGHT);

    await client.payment.refundRecorded({
      paymentId: payment.id,
      amount: 0.25 * NIGHT,
      reason: 'Overpaid',
    });

    await expect(depositOf(client, group)).resolves.toMatchObject({
      received: 0.5 * NIGHT,
      remaining: 1.5 * NIGHT,
    });
  });

  it('a cancelled payment leaves received', async () => {
    const { client, group } = await setUp({ depositRequired: 2 * NIGHT });
    const { folioId } = await depositOf(client, group);
    const kept = await pay(client, folioId, 0.75 * NIGHT);
    const wrong = await pay(client, folioId, 0.5 * NIGHT);

    await client.payment.cancelRecorded({ paymentId: wrong.id, reason: 'Wrong amount' });

    expect(kept.paidAmount).toBe(0.75 * NIGHT);
    await expect(depositOf(client, group)).resolves.toMatchObject({
      received: 0.75 * NIGHT,
      remaining: 1.25 * NIGHT,
    });
  });

  it('setting a requirement later opens the master folio', async () => {
    const { org, client, group } = await setUp();

    const deposit = await client.reservation.setGroupDeposit({ ...group, required: 2 * NIGHT });

    expect(deposit).toMatchObject({ required: 2 * NIGHT, received: 0, remaining: 2 * NIGHT });
    expect(deposit.folioId).not.toBeNull();
    expect((await masterOf(client, group)).payments).toHaveLength(0);
    expect(await rowsOf(org)).toHaveLength(1);
  });

  it('keeps the master folio a group booked with', async () => {
    const { client, group } = await setUp({ masterFolio: true });
    const { folioId } = await depositOf(client, group);

    await expect(
      client.reservation.setGroupDeposit({ ...group, required: NIGHT }),
    ).resolves.toMatchObject({ required: NIGHT, folioId });
    expect(folioId).not.toBeNull();
  });

  it('lowering below received gives remaining 0', async () => {
    const { client, group } = await setUp({ depositRequired: 2 * NIGHT });
    const { folioId } = await depositOf(client, group);
    await pay(client, folioId, 0.75 * NIGHT);

    await expect(
      client.reservation.setGroupDeposit({ ...group, required: 0.5 * NIGHT }),
    ).resolves.toMatchObject({ required: 0.5 * NIGHT, received: 0.75 * NIGHT, remaining: 0 });
  });

  it('clearing keeps payments', async () => {
    const { org, client, group } = await setUp({ depositRequired: 2 * NIGHT });
    const { folioId } = await depositOf(client, group);
    await pay(client, folioId, 0.75 * NIGHT);

    await expect(
      client.reservation.setGroupDeposit({ ...group, required: null }),
    ).resolves.toMatchObject({ required: null, received: 0.75 * NIGHT, remaining: 0, folioId });
    expect((await masterOf(client, group)).payments).toHaveLength(1);
    expect(await auditEntriesOf(org)).toContainEqual(
      expect.objectContaining({
        action: 'pms.group.deposit_changed',
        changes: { depositRequired: { from: 2 * NIGHT, to: null } },
      }),
    );
  });

  it('calculated follows rate-plan deposits', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 3);
    const plan = await depositPlan(client, place, 50);
    const { groupId } = await client.reservation.createGroup(booking(place, plan.id));

    const deposit = await depositOf(client, { propertyId: place.property.id, groupId });

    expect(deposit.calculated).toBe(NIGHT);
    expect(deposit.required).toBeNull();
    expect(deposit.shares).toHaveLength(2);
    expect(deposit.shares).toContainEqual(
      expect.objectContaining({
        roomTypeName: 'Standard',
        ratePlanName: 'Pay a deposit',
        total: NIGHT,
        deposit: 0.5 * NIGHT,
      }),
    );

    await client.reservation.cancel({ id: deposit.shares[0]?.reservationId ?? '', reason: 'Ill' });

    const left = await depositOf(client, { propertyId: place.property.id, groupId });
    expect(left.calculated).toBe(0.5 * NIGHT);
    expect(left.shares).toHaveLength(1);
  });

  it('a group with no rooms booked cannot take a requirement', async () => {
    const { client, group } = await setUp();
    const { rooms } = await client.reservation.getGroup(group);

    for (const room of rooms)
      await client.reservation.cancel({ id: room.id, reason: 'Called off' });

    await expect(
      client.reservation.setGroupDeposit({ ...group, required: NIGHT }),
    ).rejects.toMatchObject({ code: 'GROUP_NOT_BOOKED' });
    await expect(depositOf(client, group)).resolves.toMatchObject({
      required: null,
      folioId: null,
    });
    expect((await client.folio.list({ propertyId: group.propertyId })).items).toHaveLength(2);
    await expect(
      client.reservation.setGroupDeposit({ ...group, required: null }),
    ).resolves.toMatchObject({ required: null });
  });

  it('a zero requirement is refused; null clears', async () => {
    const { client, place, group } = await setUp();

    await expect(
      client.reservation.setGroupDeposit({ ...group, required: 0 }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      client.reservation.createGroup({ ...booking(place), depositRequired: 0 }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(depositOf(client, group)).resolves.toMatchObject({ folioId: null });
  });

  it('reader cannot set the requirement', async () => {
    const { org, group } = await setUp({ depositRequired: 2 * NIGHT });
    const viewer = clientAs(org, [PERMISSIONS.reservationView]);

    await expect(
      viewer.reservation.setGroupDeposit({ ...group, required: NIGHT }),
    ).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: PERMISSIONS.reservationManage },
    });
    await expect(
      clientAs(newOrg()).reservation.setGroupDeposit({ ...group, required: NIGHT }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(depositOf(viewer, group)).resolves.toMatchObject({
      required: 2 * NIGHT,
      received: 0,
      remaining: 2 * NIGHT,
    });
  });

  it('concurrent setGroupDeposit', async () => {
    const { org, client, group } = await setUp();

    await Promise.all([
      client.reservation.setGroupDeposit({ ...group, required: NIGHT }),
      client.reservation.setGroupDeposit({ ...group, required: 2 * NIGHT }),
    ]);

    const rows = await rowsOf(org);
    expect(rows).toHaveLength(1);
    expect([NIGHT, 2 * NIGHT]).toContain(rows[0]?.depositRequired);
    expect((await client.folio.list({ propertyId: group.propertyId })).items).toHaveLength(3);
  });
});
