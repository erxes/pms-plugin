import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { manifest } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { clientAs, daysFromNow, guest, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';

describe('report summary', () => {
  it('puts work on the day it was done in the property time zone', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const roomId = place.rooms[0]?.id ?? '';

    await client.property.update({ id: place.property.id, timezone: 'Asia/Ulaanbaatar' });
    await client.room.setStatus({ id: roomId, status: 'vacant_dirty' });

    const task = await client.housekeeping.create({ roomId, type: 'deep_clean' });

    await client.housekeeping.start({ id: task.id });
    await client.housekeeping.complete({ id: task.id });
    await client.maintenance.create({
      propertyId: place.property.id,
      roomId,
      category: 'plumbing',
      description: 'The shower leaks',
    });

    await withOrg(org, async (tx) => {
      await tx.execute(
        sql`update pms_housekeeping_tasks set started_at = '2026-11-15T16:00:00Z', completed_at = '2026-11-15T16:30:00Z'`,
      );
      await tx.execute(sql`update pms_maintenance_orders set created_at = '2026-11-15T16:30:00Z'`);
    });

    const on = (day: string) =>
      client.report.summary({ propertyId: place.property.id, from: day, to: day });

    await expect(on('2026-11-16')).resolves.toMatchObject({
      housekeeping: { done: 1, averageMinutes: 30 },
      maintenance: { opened: 1 },
    });
    await expect(on('2026-11-15')).resolves.toMatchObject({
      housekeeping: { done: 0 },
      maintenance: { opened: 0 },
    });
  });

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
    expect(summary.revenue).toEqual([{ source: 'rooms', amount: 2 * NIGHT }]);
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

  it('splits a period into company and individual bookings that add up to all', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);

    const book = (roomId: string | undefined, companyId: string | null) =>
      client.reservation.create({
        ...stayOf(place, 0, 2),
        roomId,
        companyId,
        guests: [guest],
        confirm: true,
      });

    const own = await book(place.rooms[0]?.id, null);
    const company = await book(place.rooms[1]?.id, null);

    await client.reservation.modify({ id: company.id, companyId: 'company-1' });

    for (const reservation of [own, company]) {
      await client.stay.checkIn({ reservationId: reservation.id });
    }

    const period = { propertyId: place.property.id, from: daysFromNow(0), to: daysFromNow(1) };

    const reportFor = async (booker: 'all' | 'company' | 'individual') => {
      const summary = await client.report.summary({ ...period, booker });
      const { channels } = await client.report.channels({ ...period, booker });

      return {
        sold: summary.total.sold,
        roomRevenue: summary.total.roomRevenue,
        reservations: summary.channels.map((row) => row.reservations),
        revenue: summary.revenue,
        channels: channels.map((row) => row.reservations),
      };
    };

    const one = {
      sold: 2,
      roomRevenue: 2 * NIGHT,
      reservations: [1],
      revenue: [{ source: 'rooms', amount: 2 * NIGHT }],
      channels: [1],
    };

    expect(await reportFor('company')).toEqual(one);
    expect(await reportFor('individual')).toEqual(one);
    expect(await reportFor('all')).toEqual({
      sold: 4,
      roomRevenue: 4 * NIGHT,
      reservations: [2],
      revenue: [{ source: 'rooms', amount: 4 * NIGHT }],
      channels: [2],
    });
  });
});

const roleOf = (key: string) =>
  manifest.permissionSets.find((set) => set.key === key)?.permissions ?? [];

const busyHotel = async (org: string) => {
  const client = clientAs(org);
  const place = await hotel(client, 2);

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 2),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: reservation.id });

  return place;
};

describe('overview', () => {
  it('shows a housekeeper the rooms and the work, and no money', async () => {
    const org = newOrg();
    const place = await busyHotel(org);

    const overview = await clientAs(org, roleOf('housekeeper')).report.overview({
      propertyId: place.property.id,
    });

    expect(overview).toMatchObject({
      inHouse: 1,
      day: { rooms: 2, sold: 1, occupancy: 50 },
      roomTypes: [{ name: 'Standard', rooms: 2, sold: 1, available: 2 }],
      rates: null,
      outstanding: null,
    });
    expect(overview.day).not.toHaveProperty('adr');
    expect(overview.roomTypes[0]).not.toHaveProperty('roomRevenue');
    expect(overview).not.toHaveProperty('outstandingBalance');
  });

  it('shows restaurant staff what is owed and not the room rates', async () => {
    const org = newOrg();
    const place = await busyHotel(org);

    const overview = await clientAs(org, roleOf('restaurant_staff')).report.overview({
      propertyId: place.property.id,
    });

    expect(overview).toMatchObject({ rates: null, outstanding: { folios: 1, balance: 2 * NIGHT } });
  });

  it('shows a revenue manager the rates and what is owed', async () => {
    const org = newOrg();
    const place = await busyHotel(org);

    const overview = await clientAs(org, roleOf('revenue_manager')).report.overview({
      propertyId: place.property.id,
    });

    expect(overview).toMatchObject({
      rates: { roomRevenue: NIGHT, adr: NIGHT, revPar: NIGHT / 2 },
      outstanding: { folios: 1, balance: 2 * NIGHT },
    });
  });

  it('counts only arrivals due today that still need a room', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 3);

    await client.reservation.create({ ...stayOf(place, 0, 1), confirm: true });
    await client.reservation.create({ ...stayOf(place, 1, 2), confirm: true });
    await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: place.rooms[0]?.id,
      confirm: true,
    });
    const late = await client.reservation.create({ ...stayOf(place, 2, 3), confirm: true });
    await withOrg(org, (tx) =>
      tx.execute(
        sql`update pms_reservations set check_in = ${daysFromNow(-1)} where id = ${late.id}`,
      ),
    );

    await expect(client.report.overview({ propertyId: place.property.id })).resolves.toMatchObject({
      arrivalsDue: 3,
      unassigned: 1,
    });
  });

  it('counts a discount against room revenue and shows what the hotel owes back', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 2),
      roomId: place.rooms[0]?.id,
      guests: [guest],
      discount: NIGHT,
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: reservation.id });

    const { folio } = await client.reservation.get({ id: reservation.id });

    await client.payment.record({ folioId: folio.id, method: 'cash', amount: NIGHT + 50_000 });

    const summary = await client.report.summary({
      propertyId: place.property.id,
      from: daysFromNow(0),
      to: daysFromNow(1),
    });

    const { outstanding } = await client.report.overview({ propertyId: place.property.id });

    expect(summary.total).toMatchObject({ sold: 2, roomRevenue: NIGHT });
    expect(summary).not.toHaveProperty('outstanding');
    expect(outstanding).toEqual({ folios: 0, balance: 0, creditFolios: 1, credit: 50_000 });
  });
});
