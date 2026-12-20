import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import {
  ALL,
  clientAs,
  daysFromNow,
  eventsOf,
  hotel,
  newOrg,
  NIGHT,
  stayOf,
} from '#/test/helpers.ts';

const setup = async (nights: number) => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client, 3);

  const groupBooking = await client.reservation.createGroup({
    ...stayOf(place, 0, nights),
    groupName: 'Regional choir',
    masterFolio: true,
    stage: 'confirm',
    rooms: place.rooms.slice(0, 2).map((room, i) => ({
      roomId: room.id,
      roomTypeId: room.roomTypeId,
      ratePlanId: place.plan.id,
      guest: { firstName: `Guest ${i}` },
    })),
  });

  const group = { groupId: groupBooking.groupId, propertyId: place.property.id };
  const list = await client.reservation.getGroup(group);
  const first = await client.reservation.get({ id: groupBooking.reservationId });

  return { org, client, place, group, first, masterId: list.masterFolio?.id ?? '' };
};

describe('group folios at the front desk', () => {
  it('keeps extras personal and added nights on the master through a room move, then settles every room together', async () => {
    const { org, client, place, group, first, masterId } = await setup(1);
    await client.stay.checkInGroup(group);
    const firstStay = (await client.reservation.get({ id: first.id })).stay;
    await client.stay.move({ id: firstStay?.id ?? '', roomId: place.rooms[2]?.id ?? '' });
    await client.stay.extend({ id: firstStay?.id ?? '', checkOut: daysFromNow(2) });
    await expect(client.folio.get({ id: masterId })).resolves.toMatchObject({
      totals: { charges: 3 * NIGHT },
    });
    await client.folio.addCharge({
      folioId: first.folio.id,
      kind: 'fee',
      description: 'Laundry',
      unitPrice: 8500,
    });

    // The rooming list shows what each room owes before the group checks out.
    const owing = (await client.reservation.getGroup(group)).rooms.find(
      (room) => room.id === first.id,
    );

    expect(owing?.balance).toBe(8500);
    await expect(client.stay.checkOutGroup(group)).rejects.toMatchObject({
      code: 'BALANCE_DUE',
      data: { folioId: first.folio.id, balance: 8500 },
    });
    await client.payment.record({ folioId: first.folio.id, method: 'cash', amount: 8500 });
    await expect(client.stay.checkOutGroup(group)).rejects.toMatchObject({
      code: 'BALANCE_DUE',
      data: { folioId: masterId, balance: 2 * NIGHT },
    });

    const desk = clientAs(
      org,
      ALL.filter((permission) => permission !== PERMISSIONS.folioClose),
    );

    await expect(desk.stay.checkOutGroup({ ...group, leaveBalance: true })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: PERMISSIONS.folioClose },
    });
    expect((await client.reservation.getGroup(group)).rooms.map((r) => r.status)).toEqual([
      'checked_in',
      'checked_in',
    ]);
    await client.payment.record({ folioId: masterId, method: 'card', amount: 2 * NIGHT });
    await expect(client.stay.checkOutGroup(group)).resolves.toEqual({ count: 2 });
    await expect(client.stay.checkOutGroup(group)).resolves.toEqual({ count: 0 });
    await expect(client.folio.get({ id: masterId })).resolves.toMatchObject({
      status: 'closed',
      totals: { charges: 2 * NIGHT, balance: 0 },
    });
    const rooms = (await client.reservation.getGroup(group)).rooms;

    for (const room of rooms) {
      await expect(client.reservation.get({ id: room.id })).resolves.toMatchObject({
        status: 'checked_out',
        folio: { status: 'closed' },
        stay: { status: 'checked_out' },
      });
      await expect(client.room.get({ id: room.roomId ?? '' })).resolves.toMatchObject({
        state: 'vacant_dirty',
      });
    }
  });

  it('reopens the actual transferred folio on early departure and republishes the resulting balances', async () => {
    const { org, client, place, group, first, masterId } = await setup(2);
    await client.reservation.modify({ id: first.id, discount: 20_000 });
    await client.stay.checkInGroup(group);
    const outsider = await client.reservation.create(stayOf(place, 3, 4));
    const recipient = (await client.reservation.get({ id: outsider.id })).folio;
    const master = await client.folio.get({ id: masterId });

    const secondNight = master.items.find(
      (item) => item.sourceId === `${first.id}:${daysFromNow(1)}`,
    );

    const discount = master.items.find((item) => item.sourceId === first.id);
    await client.folio.transfer({ itemId: secondNight?.id ?? '', toFolioId: recipient.id });
    await client.folio.transfer({ itemId: discount?.id ?? '', toFolioId: recipient.id });
    await client.payment.record({ folioId: recipient.id, method: 'cash', amount: 80_000 });
    await client.folio.setClosed({ id: recipient.id, closed: true });

    await client.stay.checkOutGroup({ ...group, leaveBalance: true });
    await expect(client.folio.get({ id: recipient.id })).resolves.toMatchObject({
      status: 'open',
      totals: { charges: -10_000, paid: 80_000, balance: -90_000 },
    });
    await expect(client.folio.get({ id: masterId })).resolves.toMatchObject({
      status: 'open',
      totals: { charges: 2 * NIGHT },
    });

    const adjustments = (await eventsOf(org))
      .filter(
        (event) =>
          event.type === 'pms.folio.balance_changed' &&
          String(event.payload.reason).startsWith('Left on'),
      )
      .map((e) => e.payload.folioId);

    expect(adjustments).toEqual(expect.arrayContaining([masterId, recipient.id]));
    await client.payment.record({ folioId: masterId, method: 'cash', amount: 2 * NIGHT });
    await expect(client.folio.get({ id: masterId })).resolves.toMatchObject({
      status: 'closed',
      totals: { balance: 0 },
    });
  });

  it('keeps a fully paid master open during the group and checks the final bill even on individual checkout', async () => {
    const { client, group, first, masterId } = await setup(1);
    await client.stay.checkInGroup(group);
    await client.payment.record({ folioId: masterId, method: 'cash', amount: 2 * NIGHT });
    await expect(client.folio.get({ id: masterId })).resolves.toMatchObject({
      status: 'open',
      totals: { balance: 0 },
    });
    await client.folio.addCharge({
      folioId: masterId,
      kind: 'fee',
      description: 'Group equipment',
      unitPrice: 20_000,
    });
    const guests = (await client.reservation.getGroup(group)).rooms;
    const firstStay = (await client.reservation.get({ id: first.id })).stay;

    const lastStay = (
      await client.reservation.get({ id: guests.find((room) => room.id !== first.id)?.id ?? '' })
    ).stay;

    await client.stay.checkOut({ id: firstStay?.id ?? '' });
    await expect(client.stay.checkOut({ id: lastStay?.id ?? '' })).rejects.toMatchObject({
      code: 'BALANCE_DUE',
      data: { folioId: masterId, balance: 20_000 },
    });
    await client.payment.record({ folioId: masterId, method: 'cash', amount: 20_000 });
    await client.stay.checkOut({ id: lastStay?.id ?? '' });
    await expect(client.folio.get({ id: masterId })).resolves.toMatchObject({ status: 'closed' });
  });
});
