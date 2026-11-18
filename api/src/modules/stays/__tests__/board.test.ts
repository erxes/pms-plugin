import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { todayIn } from '#/lib/dates.ts';
import { clientAs, daysFromNow, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

const numbers = (rows: { number: string }[]) => rows.map((row) => row.number);

describe('the front desk board', () => {
  it('sorts the day into arrivals, overdue arrivals, guests in house and departures', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 4);

    const booked = (roomIndex: number, nights = 1) =>
      client.reservation.create({
        ...stayOf(place, 0, nights),
        roomId: place.rooms[roomIndex]?.id,
        guests: [guest],
        confirm: true,
      });

    const arriving = await booked(0);
    const late = await booked(1);
    const staying = await booked(2, 2);
    const leaving = await booked(3);

    await client.stay.checkIn({ reservationId: staying.id });
    await client.stay.checkIn({ reservationId: leaving.id });

    // Yesterday's arrival who has not come, and a guest whose last night was last night.
    await withOrg(org, async (tx) => {
      await tx.execute(
        sql`update pms_reservations set check_in = ${daysFromNow(-1)}, check_out = ${daysFromNow(1)} where id = ${late.id}`,
      );
      await tx.execute(
        sql`update pms_reservations set check_in = ${daysFromNow(-1)}, check_out = ${daysFromNow(0)} where id = ${leaving.id}`,
      );
    });

    const board = await client.stay.board({ propertyId: place.property.id });

    expect(board.today).toBe(daysFromNow(0));
    expect(numbers(board.arrivals)).toEqual([arriving.number]);
    expect(numbers(board.overdue)).toEqual([late.number]);
    expect(numbers(board.departures)).toEqual([leaving.number]);
    expect(numbers(board.inHouse)).toEqual([leaving.number, staying.number]);
  });

  it('leaves out bookings that were cancelled, held or never confirmed', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);

    const cancelled = await client.reservation.create({ ...stayOf(place, 0, 1), confirm: true });

    await client.reservation.cancel({ id: cancelled.id, reason: 'Plans changed' });
    await client.reservation.create(stayOf(place, 0, 1));

    await expect(client.stay.board({ propertyId: place.property.id })).resolves.toMatchObject({
      arrivals: [],
      overdue: [],
      departures: [],
      inHouse: [],
    });
  });

  it('counts today in the property’s time zone', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);

    // UTC+14 and UTC-11 are on different dates for most of the day.
    for (const timezone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
      await client.property.update({ id: place.property.id, timezone });

      await expect(client.stay.board({ propertyId: place.property.id })).resolves.toMatchObject({
        today: todayIn(timezone),
      });
    }
  });

  it('shows another organisation’s property to no one', async () => {
    const place = await hotel(clientAs(newOrg()), 1);

    await expect(
      clientAs(newOrg()).stay.board({ propertyId: place.property.id }),
    ).rejects.toMatchObject({ defined: true, code: 'NOT_FOUND', status: 404 });
  });
});
