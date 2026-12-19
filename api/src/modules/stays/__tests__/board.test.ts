import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { todayIn } from '#/lib/dates.ts';
import { clientAs, daysFromNow, guest, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';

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

  it('shows room readiness and the actual balance to a member with folio access', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const desk = clientAs(org, [PERMISSIONS.reservationView]);
    const place = await hotel(client);
    const [first, second] = place.rooms;
    const input = { propertyId: place.property.id };

    const arrival = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: first?.id,
      confirm: true,
    });

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: second?.id,
      guests: [guest],
      confirm: true,
    });

    const stay = await client.stay.checkIn({ reservationId: reservation.id });
    const { folio } = await client.reservation.get({ id: reservation.id });

    await client.room.setStatus({ id: first?.id ?? '', status: 'vacant_dirty' });
    await client.payment.record({ folioId: folio.id, amount: NIGHT / 2, method: 'cash' });

    await expect(client.stay.board(input)).resolves.toMatchObject({
      arrivals: [{ id: arrival.id, roomState: 'vacant_dirty', balance: 0 }],
      inHouse: [{ id: reservation.id, roomState: 'occupied', balance: NIGHT / 2 }],
    });
    await expect(desk.stay.board(input)).resolves.toMatchObject({
      arrivals: [{ id: arrival.id, roomState: 'vacant_dirty', balance: null }],
      inHouse: [{ id: reservation.id, roomState: 'occupied', balance: null }],
    });

    await client.stay.checkOut({ id: stay.id, leaveBalance: true });

    await expect(client.stay.board(input)).resolves.toMatchObject({
      arrivals: [{ id: arrival.id }],
      departures: [],
      inHouse: [],
    });
  });

  it('narrows every queue by the reservation list’s search and filter', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 3);
    const propertyId = place.property.id;

    const booked = (firstName: string, roomId?: string) =>
      client.reservation.create({
        ...stayOf(place, 0, 2),
        roomId,
        guests: [{ firstName, lastName: 'Dorj' }],
        confirm: true,
      });

    const saraa = await booked('Saraa', place.rooms[0]?.id);
    const unroomed = await booked('Tuya');
    const staying = await booked('Saraa', place.rooms[1]?.id);

    await client.stay.checkIn({ reservationId: staying.id });

    await expect(client.stay.board({ propertyId, search: 'saraa' })).resolves.toMatchObject({
      arrivals: [{ id: saraa.id }],
      inHouse: [{ id: staying.id }],
    });

    const withoutRoom = JSON.stringify({
      match: 'all',
      rules: [{ path: 'subject.roomNumber', op: 'not_exists' }],
    });

    await expect(client.stay.board({ propertyId, filter: withoutRoom })).resolves.toMatchObject({
      arrivals: [{ id: unroomed.id }],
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
