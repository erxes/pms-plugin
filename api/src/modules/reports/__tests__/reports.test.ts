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
      rates: null,
      outstanding: null,
    });
    expect(overview.day).not.toHaveProperty('adr');
    expect(overview).not.toHaveProperty('outstandingBalance');
  });

  it('shows the front desk what is owed and not the room rates', async () => {
    const org = newOrg();
    const place = await busyHotel(org);

    const overview = await clientAs(org, roleOf('front_desk')).report.overview({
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
