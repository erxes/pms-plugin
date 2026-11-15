import { describe, expect, it } from 'vite-plus/test';
import { clientAs, daysFromNow, guest, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';

describe('report summary', () => {
  it('counts the "To" day in the rows and in every figure', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);
    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 2),
      roomId: place.rooms[0]?.id,
      guests: [guest],
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: reservation.id });

    const summary = await client.report.summary({
      propertyId: place.property.id,
      from: daysFromNow(0),
      to: daysFromNow(1),
    });

    expect(summary.days.map((day) => day.day)).toEqual([daysFromNow(0), daysFromNow(1)]);
    expect(summary.total).toMatchObject({ rooms: 4, sold: 2, occupancy: 50 });
    expect(summary.channels).toMatchObject([{ reservations: 1, nights: 2 }]);
    expect(summary.revenue).toEqual([{ kind: 'room', amount: 2 * NIGHT }]);
  });

  it('reports a single day when "From" and "To" are the same day', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);

    const summary = await client.report.summary({
      propertyId: place.property.id,
      from: daysFromNow(0),
      to: daysFromNow(0),
    });

    expect(summary.days.map((day) => day.day)).toEqual([daysFromNow(0)]);
    expect(summary.total).toMatchObject({ rooms: 2 });
  });
});
