import { describe, expect, it } from 'vite-plus/test';
import { clientAs, hotel, newOrg, stayOf } from '#/test/helpers.ts';

/** A group of two rooms with a master folio, and a restaurant selling tea. */
const groupAtDinner = async () => {
  const client = clientAs(newOrg());
  const place = await hotel(client, 2);

  const { groupId } = await client.reservation.createGroup({
    ...stayOf(place, 0, 1),
    groupName: 'Choir',
    stage: 'confirm',
    masterFolio: true,
    rooms: place.rooms.map((room, i) => ({
      roomId: room.id,
      roomTypeId: room.roomTypeId,
      ratePlanId: place.plan.id,
      guest: { firstName: `Singer ${i + 1}` },
    })),
  });

  const group = await client.reservation.getGroup({ propertyId: place.property.id, groupId });
  const singer = await client.reservation.get({ id: group.rooms[0]?.id ?? '' });
  const outlet = await client.outlet.create({ propertyId: place.property.id, name: 'Restaurant' });
  const tea = await client.outlet.addItem({ outletId: outlet.id, name: 'Tea', price: 3_000_00 });

  const teaFor = async () => {
    const check = await client.check.open({ outletId: outlet.id });

    await client.check.addLine({ checkId: check.id, itemId: tea.id });

    return check;
  };

  return { client, place, group, singer, teaFor };
};

describe('a check charged to a room', () => {
  it('lands on the guest’s own folio, not the group’s, and names its check', async () => {
    const { client, place, group, singer, teaFor } = await groupAtDinner();
    const stay = await client.stay.checkIn({ reservationId: singer.id });
    const check = await teaFor();

    await client.check.chargeToRoom({ id: check.id, reservationId: singer.id });

    const own = await client.folio.get({ id: singer.folio.id });

    expect(own.items.filter((item) => item.sourceType === 'check_line')).toEqual([
      expect.objectContaining({
        description: 'Tea',
        amount: 3_000_00,
        checkId: check.id,
        checkNumber: check.number,
      }),
    ]);

    // The group's master folio carries the room nights, with no check behind them.
    const masterId = group.deposit.folioId ?? '';
    const master = await client.folio.get({ id: masterId });

    expect(
      master.items.map(({ kind, checkId, checkNumber }) => ({ kind, checkId, checkNumber })),
    ).toEqual(expect.arrayContaining([{ kind: 'room', checkId: null, checkNumber: null }]));
    expect(master.items.filter((item) => item.checkId)).toEqual([]);

    // The desk moves a charge to the master folio by the group's name.
    const { items } = await client.folio.list({ propertyId: place.property.id });

    expect(items.find((folio) => folio.id === masterId)).toMatchObject({
      groupName: 'Choir',
      reservationId: null,
    });

    await client.stay.checkOut({ id: stay.id, leaveBalance: true });

    const late = await teaFor();

    await expect(
      client.check.chargeToRoom({ id: late.id, reservationId: singer.id }),
    ).rejects.toMatchObject({ code: 'NOT_IN_HOUSE' });
  });
});
