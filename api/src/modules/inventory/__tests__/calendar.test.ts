import { describe, expect, it } from 'vite-plus/test';
import { clientAs, daysFromNow, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

describe('calendar', () => {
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
