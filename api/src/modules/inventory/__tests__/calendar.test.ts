import { describe, expect, it } from 'vite-plus/test';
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
});
