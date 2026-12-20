import { describe, expect, it } from 'vite-plus/test';
import { clientAs, daysFromNow, guest, NIGHT, newOrg, stayOf } from '#/test/helpers.ts';
import { moveStay, nightHotel } from './fixtures.ts';

const [twoDaysAgo, yesterday, today] = [daysFromNow(-2), daysFromNow(-1), daysFromNow(0)];

describe('guests who stay past their check-out day', () => {
  it('count as sold with no rate, leave ADR alone and close as the report shows them', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await nightHotel(client);
    const propertyId = place.property.id;

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: place.rooms[0]?.id,
      guests: [guest],
      confirm: true,
    });

    const stay = await client.stay.checkIn({ reservationId: reservation.id });

    // One priced night two days ago, due out yesterday, still in house.
    await moveStay(org, reservation.id, -2);

    const report = () => client.report.summary({ propertyId, from: twoDaysAgo, to: today });

    await expect(report()).resolves.toMatchObject({
      days: [
        { day: twoDaysAgo, sold: 1, overstays: 0, roomRevenue: NIGHT, adr: NIGHT },
        { day: yesterday, sold: 1, overstays: 1, roomRevenue: 0, occupancy: 100, adr: null },
        { day: today, sold: 1, overstays: 1, roomRevenue: 0, adr: null },
      ],
      total: { sold: 3, overstays: 2, roomRevenue: NIGHT, adr: NIGHT },
    });

    // The night audit lists the room for each night the report counts, flagged with no rate.
    const overstay = {
      reservationId: reservation.id,
      room: place.rooms[0]?.number,
      rate: null,
      posted: null,
      status: 'overstay',
    };

    await expect(client.day.nights({ propertyId, day: yesterday })).resolves.toMatchObject([
      overstay,
    ]);
    await expect(client.day.nights({ propertyId, day: today })).resolves.toMatchObject([
      { reservationId: reservation.id, rate: null, status: 'overstay' },
    ]);

    await client.stay.checkOut({ id: stay.id, leaveBalance: true });

    // Left this morning: the night stayed over is still sold, tonight is not.
    await expect(report()).resolves.toMatchObject({
      days: [
        { day: twoDaysAgo, sold: 1, overstays: 0 },
        { day: yesterday, sold: 1, overstays: 1, adr: null },
        { day: today, sold: 0, overstays: 0 },
      ],
      total: { sold: 2, overstays: 1, roomRevenue: NIGHT, adr: NIGHT },
    });
    await expect(client.day.nights({ propertyId, day: yesterday })).resolves.toMatchObject([
      overstay,
    ]);
    await expect(client.day.nights({ propertyId, day: today })).resolves.toEqual([]);

    const open = await client.day.audit({ propertyId, day: yesterday });

    expect(open.figures).toMatchObject({ sold: 1, overstays: 1, occupancy: 100, adr: null });

    await client.day.close({
      propertyId,
      day: yesterday,
      acknowledged: open.exceptions.map((exception) => exception.kind),
    });

    await expect(client.day.audit({ propertyId, day: yesterday })).resolves.toMatchObject({
      close: { sold: 1, overstays: 1, roomRevenue: 0 },
      figures: { sold: 1, overstays: 1, occupancy: 100, adr: null },
    });
    await expect(
      client.day.list({ propertyId, from: yesterday, to: yesterday }),
    ).resolves.toMatchObject({ days: [{ day: yesterday, sold: 1, overstays: 1 }] });
  });
});
