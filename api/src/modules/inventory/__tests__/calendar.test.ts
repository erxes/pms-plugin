import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { clientAs, daysFromNow, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

describe('calendar', () => {
  it('offers only rooms of the booked type that are free throughout an unassigned stay', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 3);
    const [taken, blocked, free] = place.rooms;

    await client.reservation.create({ ...stayOf(place, 2, 3), roomId: taken?.id, confirm: true });
    await client.room.block({
      roomId: blocked?.id ?? '',
      kind: 'out_of_order',
      fromDate: daysFromNow(0),
    });
    const reservation = await client.reservation.create({ ...stayOf(place, 1, 4), confirm: true });

    await expect(
      client.calendar.assignableRooms({ reservationId: reservation.id }),
    ).resolves.toMatchObject([{ id: free?.id, number: free?.number }]);
    await client.reservation.assignRoom({ id: reservation.id, roomId: free?.id ?? '' });
    await expect(
      client.calendar.assignableRooms({ reservationId: reservation.id }),
    ).resolves.toEqual([]);
  });

  it('names the stay of each guest in house, so the chart can move or extend it', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);
    const range = { propertyId: place.property.id, from: daysFromNow(0), to: daysFromNow(7) };

    const staying = await client.reservation.create({
      ...stayOf(place, 0, 2),
      roomId: place.rooms[0]?.id,
      guests: [guest],
      confirm: true,
    });

    await client.reservation.create({ ...stayOf(place, 1, 2), confirm: true });

    const stay = await client.stay.checkIn({ reservationId: staying.id });

    await expect(client.calendar.grid(range)).resolves.toMatchObject({
      stays: [{ id: stay.id, reservationId: staying.id }],
    });
  });

  it('shows a guest still in house after check-out, who holds the room tonight', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: place.rooms[0]?.id,
      guests: [guest],
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: reservation.id });
    // The stay was two nights ago to yesterday, and the guest is still in the room.
    await withOrg(org, (tx) =>
      tx.execute(
        sql`update pms_reservations set check_in = ${daysFromNow(-2)}, check_out = ${daysFromNow(-1)}
          where id = ${reservation.id}`,
      ),
    );

    const grid = await client.calendar.grid({
      propertyId: place.property.id,
      from: daysFromNow(0),
      to: daysFromNow(7),
    });

    expect(grid.reservations).toMatchObject([
      { id: reservation.id, status: 'checked_in', checkOut: daysFromNow(-1) },
    ]);
  });

  it('lists rooms by their number, so room 9 comes before room 10', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 0);

    await Promise.all(
      ['10', '9', 'D2', '11', 'D1', '2'].map((number) =>
        client.room.create({
          propertyId: place.property.id,
          roomTypeId: place.roomType.id,
          number,
        }),
      ),
    );

    const grid = await client.calendar.grid({
      propertyId: place.property.id,
      from: daysFromNow(0),
      to: daysFromNow(7),
    });

    expect(grid.rooms.map((room) => room.number)).toEqual(['2', '9', '10', '11', 'D1', 'D2']);
  });
});
