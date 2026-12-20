import { describe, expect, it } from 'vite-plus/test';
import { clientAs, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

const COOK = ['pms.property.view', 'pms.check.view', 'pms.kitchen.work'];

/** A hotel with a restaurant selling soup, and a guest checked in to room 101. */
const roomService = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client);
  const outlet = await client.outlet.create({ propertyId: place.property.id, name: 'Restaurant' });
  const soup = await client.outlet.addItem({ outletId: outlet.id, name: 'Soup', price: 10_000_00 });

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 2),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: reservation.id });

  /** A room service check for the guest with a soup sent to the kitchen. */
  const sentToRoom = async () => {
    const check = await client.check.open({
      outletId: outlet.id,
      roomReservationId: reservation.id,
    });

    await client.check.addLine({ checkId: check.id, itemId: soup.id });
    await client.check.send({ id: check.id });

    return client.check.get({ id: check.id });
  };

  return { client, cook: clientAs(org, COOK), place, outlet, reservation, sentToRoom };
};

describe('room service from the till', () => {
  it("opens a check for a guest's room, cooks it for the room and charges the room", async () => {
    const { client, cook, outlet, reservation, sentToRoom } = await roomService();
    const check = await sentToRoom();

    expect(check).toMatchObject({
      tableId: null,
      tableName: '',
      roomReservationId: reservation.id,
      reservationId: null,
      roomNumber: '101',
      guestName: 'Bat Bold',
      reservationNumber: reservation.number,
    });
    await expect(cook.kitchen.tickets({ outletId: outlet.id })).resolves.toMatchObject([
      { checkId: check.id, tableName: '', roomNumber: '101', lines: [{ name: 'Soup' }] },
    ]);

    await client.check.chargeToRoom({
      id: check.id,
      reservationId: reservation.id,
      expectedDue: check.due,
    });

    await expect(client.check.get({ id: check.id })).resolves.toMatchObject({
      status: 'closed',
      reservationId: reservation.id,
      roomReservationId: reservation.id,
      roomNumber: '101',
    });

    const stay = await client.reservation.get({ id: reservation.id });
    const folio = await client.folio.get({ id: stay.folio.id });

    expect(folio.items.filter((item) => item.checkId === check.id)).toEqual([
      expect.objectContaining({ description: 'Soup', amount: 10_000_00 }),
    ]);
  });

  it('keeps the room on the check and the ticket when the guest pays at the door', async () => {
    const { client, cook, outlet, sentToRoom } = await roomService();
    const check = await sentToRoom();

    await client.check.pay({
      id: check.id,
      payments: [{ method: 'cash', amount: check.due }],
      idempotencyKey: 'pay-room-service',
    });

    await expect(client.check.get({ id: check.id })).resolves.toMatchObject({
      status: 'closed',
      reservationId: null,
      roomNumber: '101',
      balance: 0,
    });
    await expect(cook.kitchen.tickets({ outletId: outlet.id })).resolves.toMatchObject([
      { checkId: check.id, roomNumber: '101' },
    ]);
  });

  it('refuses a guest not in the house, a stay at another property and a table too', async () => {
    const { client, place, outlet } = await roomService();

    const later = await client.reservation.create({
      ...stayOf(place, 3, 4),
      guests: [guest],
      confirm: true,
    });

    await expect(
      client.check.open({ outletId: outlet.id, roomReservationId: later.id }),
    ).rejects.toMatchObject({ code: 'NOT_IN_HOUSE' });

    const elsewhere = await hotel(client);

    const away = await client.reservation.create({
      ...stayOf(elsewhere, 0, 1),
      roomId: elsewhere.rooms[0]?.id,
      guests: [guest],
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: away.id });
    await expect(
      client.check.open({ outletId: outlet.id, roomReservationId: away.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'reservation' } });

    const [table] = await client.outlet.addTables({ outletId: outlet.id, names: ['1'] });

    await expect(
      client.check.open({
        outletId: outlet.id,
        tableId: table?.id ?? '',
        roomReservationId: later.id,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});
