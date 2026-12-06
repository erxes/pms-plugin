import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { groups } from '#/db/schema/groups.ts';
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

/** Two rooms assigned for tonight, so a member can check in now. */
const booking = (place: Hotel) => ({
  ...stayOf(place, 0, 1),
  groupName: 'Choir',
  stage: 'confirm' as const,
  rooms: place.rooms.slice(0, 2).map((room, i) => ({
    roomId: room.id,
    roomTypeId: room.roomTypeId,
    ratePlanId: place.plan.id,
    guest: { firstName: `Singer ${i + 1}` },
  })),
});

const setUp = async (extra: { masterFolio?: boolean } = {}) => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client, 3);
  const { groupId } = await client.reservation.createGroup({ ...booking(place), ...extra });

  const group = { propertyId: place.property.id, groupId };
  const [first, second] = (await client.reservation.getGroup(group)).rooms;

  return {
    org,
    client,
    group,
    first: await client.reservation.get({ id: first?.id ?? '' }),
    second: await client.reservation.get({ id: second?.id ?? '' }),
  };
};

type Group = Awaited<ReturnType<typeof setUp>>['group'];

const depositOf = async (client: Client, group: Group) =>
  (await client.reservation.getGroup(group)).deposit;

const pay = (client: Client, folioId: string, amount: number) =>
  client.payment.record({ folioId, method: 'cash', amount, idempotencyKey: randomUUID() });

const rowsOf = (org: string) => withOrg(org, (tx) => tx.select().from(groups));

describe('a master folio opened for a deposit', () => {
  it('is refused once a room has checked in on its own folio', async () => {
    const { org, client, group, first } = await setUp();

    await client.stay.checkIn({ reservationId: first.id });

    await expect(depositOf(client, group)).resolves.toMatchObject({
      requireBlocked: 'checked_in',
    });
    await expect(
      client.reservation.setGroupDeposit({ ...group, required: NIGHT }),
    ).rejects.toMatchObject({ code: 'GROUP_CHECKED_IN' });
    await expect(depositOf(client, group)).resolves.toMatchObject({
      required: null,
      folioId: null,
    });
    expect(await rowsOf(org)).toHaveLength(0);
  });

  it('is refused while a room folio holds a payment', async () => {
    const { org, client, group, first } = await setUp();

    await pay(client, first.folio.id, 0.5 * NIGHT);

    await expect(depositOf(client, group)).resolves.toMatchObject({
      requireBlocked: 'room_folio_paid',
    });
    await expect(
      client.reservation.setGroupDeposit({ ...group, required: NIGHT }),
    ).rejects.toMatchObject({ code: 'ROOM_FOLIO_PAID' });
    await expect(depositOf(client, group)).resolves.toMatchObject({
      required: null,
      folioId: null,
    });
    expect((await client.folio.list({ propertyId: group.propertyId })).items).toHaveLength(2);
    expect(await rowsOf(org)).toHaveLength(0);
    expect(await auditEntriesOf(org)).not.toContainEqual(
      expect.objectContaining({ action: 'pms.group.deposit_changed' }),
    );
  });

  it('opens once a room-folio payment is refunded to zero', async () => {
    const { client, group, first } = await setUp();
    const payment = await pay(client, first.folio.id, 0.5 * NIGHT);

    await client.payment.refundRecorded({
      paymentId: payment.id,
      amount: 0.5 * NIGHT,
      reason: 'Paid with the group',
    });

    await expect(depositOf(client, group)).resolves.toMatchObject({ requireBlocked: null });

    const deposit = await client.reservation.setGroupDeposit({ ...group, required: NIGHT });

    expect(deposit.folioId).not.toBeNull();
  });

  it('is not needed when the group booked with one, whatever the rooms hold', async () => {
    const { client, group, first, second } = await setUp({ masterFolio: true });
    const { folioId } = await depositOf(client, group);

    await pay(client, second.folio.id, 0.5 * NIGHT);
    await client.stay.checkIn({ reservationId: first.id });

    await expect(depositOf(client, group)).resolves.toMatchObject({ requireBlocked: null });
    await expect(
      client.reservation.setGroupDeposit({ ...group, required: NIGHT }),
    ).resolves.toMatchObject({ required: NIGHT, folioId });
  });
});

describe('a retried group booking', () => {
  it('a retried booking with a deposit keeps one requirement and one master folio', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 3);
    const retry = { ...booking(place), depositRequired: 2 * NIGHT, idempotencyKey: randomUUID() };

    const first = await client.reservation.createGroup(retry);
    const again = await client.reservation.createGroup(retry);

    expect(again.groupId).toBe(first.groupId);
    expect(await rowsOf(org)).toHaveLength(1);
    expect((await client.folio.list({ propertyId: place.property.id })).items).toHaveLength(3);
    expect(
      (await auditEntriesOf(org)).filter(({ action }) => action === 'pms.group.deposit_changed'),
    ).toHaveLength(1);
  });
});
