import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { clientAs, daysFromNow, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

describe('occupancy with guests past their departure', () => {
  it('counts a room as sold while its guest is still in house after the check-out day', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 3);

    const stays = await Promise.all(
      [0, 1].map(async (index) => {
        const reservation = await client.reservation.create({
          ...stayOf(place, 0, 1),
          roomId: place.rooms[index]?.id,
          guests: [guest],
          confirm: true,
        });

        return client.stay.checkIn({ reservationId: reservation.id });
      }),
    );

    // Both guests were due out yesterday and have not checked out.
    await withOrg(org, (tx) =>
      tx.execute(
        sql`update pms_reservations set check_in = ${daysFromNow(-2)}, check_out = ${daysFromNow(-1)}
          where property_id = ${place.property.id}`,
      ),
    );

    const overview = () => client.report.overview({ propertyId: place.property.id });

    await expect(overview()).resolves.toMatchObject({
      inHouse: 2,
      departuresDue: 2,
      day: { rooms: 3, sold: 2, occupancy: 66.7 },
      roomTypes: [{ rooms: 3, sold: 2 }],
    });

    const summary = await client.report.summary({
      propertyId: place.property.id,
      from: daysFromNow(-2),
      to: daysFromNow(0),
    });

    expect(summary.days.map((day) => day.sold)).toEqual([2, 2, 2]);

    await client.stay.checkOut({ id: stays[0]?.id ?? '', leaveBalance: true });

    await expect(overview()).resolves.toMatchObject({
      inHouse: 1,
      day: { sold: 1, occupancy: 33.3 },
    });
  });
});
