import { type AnyProcedure, call } from '@orpc/server';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { router } from '#/router.ts';
import {
  clientAs,
  daysFromNow,
  hotel,
  memberAs,
  newOrg,
  NIGHT,
  stayOf,
  roleOf,
} from '#/test/helpers.ts';

describe('forecast', () => {
  it('forecasts the nights from tomorrow with pickup and room types', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 4);

    await client.reservation.create({ ...stayOf(place, 0, 3), confirm: true });
    await client.reservation.create({ ...stayOf(place, 1, 2), confirm: true });

    const cancelled = await client.reservation.create({ ...stayOf(place, 1, 2), confirm: true });

    await client.reservation.cancel({ id: cancelled.id, reason: 'Plans changed' });
    await client.room.block({
      roomId: place.rooms[3]?.id ?? '',
      fromDate: daysFromNow(2),
      reason: 'Boiler',
    });

    const result = await client.report.forecast({ propertyId: place.property.id, days: 7 });

    expect(result).toMatchObject({ from: daysFromNow(1), to: daysFromNow(7) });
    expect(result.days.map((day) => day.day)).toEqual(
      [1, 2, 3, 4, 5, 6, 7].map((offset) => daysFromNow(offset)),
    );
    expect(result.days.slice(0, 3)).toMatchObject([
      { sold: 2, available: 4, occupancy: 50, pickedUp: 2, cancelled: 1, lastYear: 0 },
      { sold: 1, available: 3, roomRevenue: NIGHT, pickedUp: 1, cancelled: 0 },
      { sold: 0, available: 3, occupancy: 0, adr: null },
    ]);
    expect(result.total).toMatchObject({
      rooms: 28,
      outOfOrder: 6,
      available: 22,
      sold: 3,
      roomRevenue: 3 * NIGHT,
      pickedUp: 3,
      cancelled: 1,
    });
    expect(result.roomTypes).toMatchObject([
      { roomTypeId: place.roomType.id, rooms: 28, sold: 3, roomRevenue: 3 * NIGHT, adr: NIGHT },
    ]);
  });

  it('shows pending reservations as tentative nights, apart from the sold ones', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 4);

    await client.reservation.create({ ...stayOf(place, 1, 3), confirm: true });
    await client.reservation.create(stayOf(place, 1, 2));
    await client.reservation.create({ ...stayOf(place, 2, 3), hold: false });

    const lapsed = await client.reservation.create(stayOf(place, 1, 2));

    await withOrg(org, (tx) =>
      tx.execute(
        sql`update pms_reservations set held_until = now() - interval '1 minute' where id = ${lapsed.id}`,
      ),
    );

    const result = await client.report.forecast({ propertyId: place.property.id, days: 7 });

    expect(result.days.slice(0, 3)).toMatchObject([
      { sold: 1, occupancy: 25, tentative: 1 },
      { sold: 1, occupancy: 25, tentative: 1 },
      { sold: 0, tentative: 0 },
    ]);
    expect(result.total).toMatchObject({ sold: 2, tentative: 2 });
  });

  it('paces the books against the same nights as they stood a year ago', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 3);

    const made = await Promise.all(
      [0, 1, 2].map(() => client.reservation.create({ ...stayOf(place, 1, 2), confirm: true })),
    );

    const [early, late, dropped] = made.map((reservation) => reservation.id);

    await withOrg(org, async (tx) => {
      await tx.execute(sql`
        update pms_reservations
        set check_in = check_in - interval '1 year', check_out = check_out - interval '1 year',
          status = 'checked_out'
        where id in (${early}, ${late}, ${dropped})`);
      await tx.execute(sql`
        update pms_reservations set created_at = now() - interval '13 months' where id = ${early}`);
      await tx.execute(sql`
        update pms_reservations set created_at = now() - interval '11 months' where id = ${late}`);
      await tx.execute(sql`
        update pms_reservations
        set created_at = now() - interval '14 months', cancelled_at = now() - interval '13 months',
          status = 'cancelled'
        where id = ${dropped}`);
    });

    const result = await client.report.forecast({ propertyId: place.property.id, days: 7 });

    expect(result.days[0]).toMatchObject({ sold: 0, pickedUp: 0, lastYear: 1 });
    expect(result.total.lastYear).toBe(1);
  });

  it('looks up to a year ahead, and only as far as one of its horizons', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);

    const year = await client.report.forecast({ propertyId: place.property.id, days: 365 });

    expect(year.days).toHaveLength(365);
    expect(year.from).toBe(daysFromNow(1));
    expect(year.to).toBe(daysFromNow(365));
    // 60 nights is not one of the forecast's horizons, so only an untyped call can ask for it.
    const forecast: AnyProcedure = router.report.forecast;

    await expect(
      call(
        forecast,
        { propertyId: place.property.id, days: 60 },
        { context: { member: memberAs(org) } },
      ),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('forecasts the nights between two dates, however far ahead they start', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);

    await client.reservation.create({ ...stayOf(place, 1, 2), confirm: true });
    await client.reservation.create({ ...stayOf(place, 200, 202), confirm: true });

    const result = await client.report.forecast({
      propertyId: place.property.id,
      from: daysFromNow(199),
      to: daysFromNow(203),
    });

    expect(result).toMatchObject({ from: daysFromNow(199), to: daysFromNow(203) });
    expect(result.days.map((day) => [day.day, day.sold])).toEqual([
      [daysFromNow(199), 0],
      [daysFromNow(200), 1],
      [daysFromNow(201), 1],
      [daysFromNow(202), 0],
      [daysFromNow(203), 0],
    ]);
    expect(result.total).toMatchObject({ rooms: 10, sold: 2, roomRevenue: 2 * NIGHT });
    expect(result.roomTypes).toMatchObject([{ roomTypeId: place.roomType.id, sold: 2 }]);
  });

  it('refuses dates that start before tomorrow, end first or run past a year', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);

    const ask = (from: number, to: number) =>
      client.report.forecast({
        propertyId: place.property.id,
        from: daysFromNow(from),
        to: daysFromNow(to),
      });

    await expect(ask(0, 5)).rejects.toMatchObject({
      code: 'FORECAST_PAST',
      data: { from: daysFromNow(1) },
    });
    await expect(ask(5, 4)).rejects.toMatchObject({ code: 'TOO_MANY_DAYS', data: { max: 366 } });
    await expect(ask(1, 367)).rejects.toMatchObject({ code: 'TOO_MANY_DAYS', data: { max: 366 } });
    await expect(ask(1, 366)).resolves.toMatchObject({
      from: daysFromNow(1),
      to: daysFromNow(366),
    });
  });

  it('refuses a member without report access and another organisation', async () => {
    const org = newOrg();
    const place = await hotel(clientAs(org), 1);

    await expect(
      clientAs(org, roleOf('housekeeper')).report.forecast({
        propertyId: place.property.id,
        days: 7,
      }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(
      clientAs(newOrg()).report.forecast({ propertyId: place.property.id, days: 7 }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
