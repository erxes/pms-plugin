import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { PERMISSIONS } from '#/core.ts';
import {
  type Client,
  type Hotel,
  clientAs,
  daysFromNow,
  hotel,
  letHoldsRunOut,
  newOrg,
  roleOf,
  stayOf,
} from '#/test/helpers.ts';

const week = (place: Hotel) => ({
  propertyId: place.property.id,
  from: daysFromNow(1),
  to: daysFromNow(7),
});

/** Rooms left to sell of the hotel's own room type, from tomorrow for a week. */
const leftOf = async (client: Client, place: Hotel) => {
  const { roomTypes } = await client.report.saleable(week(place));

  return roomTypes.find((type) => type.roomTypeId === place.roomType.id)?.nights ?? [];
};

const roomOf = (place: Hotel, index: number) => place.rooms[index]?.id ?? '';

describe('rooms left to sell', () => {
  it('says when a hold on these nights next stops keeping a room', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);

    await expect(client.report.saleable(week(place))).resolves.toMatchObject({
      nextChangeIn: null,
    });

    await client.reservation.create({ ...stayOf(place, 1, 3), roomId: roomOf(place, 0) });

    const { nextChangeIn } = await client.report.saleable(week(place));

    expect(nextChangeIn).toBeGreaterThan(0);
  });

  it('counts every sellable room of a type on each night, a dirty one too', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 3);

    await client.room.setStatus({ id: roomOf(place, 0), status: 'vacant_dirty' });

    const nights = await leftOf(client, place);

    expect(nights.map((night) => night.night)).toEqual(
      [1, 2, 3, 4, 5, 6, 7].map((offset) => daysFromNow(offset)),
    );
    expect(nights[0]).toEqual({
      night: daysFromNow(1),
      total: 3,
      blocked: 0,
      sold: 0,
      held: 0,
      available: 3,
    });
  });

  it('takes a night off for each block, hold and pending reservation', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 6);

    await client.room.block({
      roomId: roomOf(place, 0),
      kind: 'out_of_order',
      fromDate: daysFromNow(1),
      toDate: daysFromNow(2),
      reason: 'Leak',
    });
    await client.room.block({
      roomId: roomOf(place, 1),
      kind: 'out_of_service',
      fromDate: daysFromNow(2),
      toDate: daysFromNow(3),
      reason: 'Paint',
    });
    await client.inventoryHold.create({
      propertyId: place.property.id,
      roomTypeId: place.roomType.id,
      checkIn: daysFromNow(3),
      checkOut: daysFromNow(4),
    });
    await client.reservation.create(stayOf(place, 4, 5));
    await client.reservation.create({ ...stayOf(place, 5, 6), confirm: true });

    const nights = await leftOf(client, place);

    expect(nights.slice(0, 6)).toMatchObject([
      { blocked: 1, sold: 0, held: 0, available: 5 },
      { blocked: 1, sold: 0, held: 0, available: 5 },
      { blocked: 0, sold: 0, held: 1, available: 5 },
      { blocked: 0, sold: 1, held: 0, available: 5 },
      { blocked: 0, sold: 1, held: 0, available: 5 },
      { blocked: 0, sold: 0, held: 0, available: 6 },
    ]);
  });

  it('gives a night back when its hold runs out', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);

    await client.inventoryHold.create({
      propertyId: place.property.id,
      roomTypeId: place.roomType.id,
      checkIn: daysFromNow(1),
      checkOut: daysFromNow(2),
    });
    await client.reservation.create(stayOf(place, 1, 2));

    expect((await leftOf(client, place))[0]).toMatchObject({ sold: 1, held: 1, available: 0 });

    await letHoldsRunOut(org);

    expect((await leftOf(client, place))[0]).toMatchObject({ sold: 0, held: 0, available: 2 });
  });

  it('goes below zero on an oversold night', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const late = await client.reservation.create(stayOf(place, 1, 2));

    await letHoldsRunOut(org);
    await client.reservation.create({ ...stayOf(place, 1, 2), confirm: true });
    // A channel booking that came in past the last room.
    await withOrg(org, (tx) =>
      tx.execute(
        sql`update pms_reservations set status = 'confirmed', held_until = null where id = ${late.id}`,
      ),
    );

    expect((await leftOf(client, place))[0]).toMatchObject({ total: 1, sold: 2, available: -1 });
  });

  it('shows zero for a type with every room blocked and a type with no rooms', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);

    const empty = await client.roomType.create({
      propertyId: place.property.id,
      code: 'SUI',
      name: 'Suite',
    });

    await client.room.block({ roomId: roomOf(place, 0), fromDate: daysFromNow(1), reason: 'Roof' });
    await client.room.block({ roomId: roomOf(place, 1), fromDate: daysFromNow(1), reason: 'Roof' });

    const { roomTypes } = await client.report.saleable(week(place));

    expect(roomTypes.map((type) => type.name)).toEqual(['Standard', 'Suite']);
    expect(roomTypes[0]?.nights.every((night) => night.available === 0)).toBe(true);
    expect(roomTypes[0]?.nights[0]).toMatchObject({ total: 2, blocked: 2 });
    expect(roomTypes[1]).toMatchObject({ roomTypeId: empty.id });
    expect(roomTypes[1]?.nights.every((night) => night.total === 0 && night.available === 0)).toBe(
      true,
    );
  });

  it('matches the calendar for the same nights', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 4);

    await client.reservation.create({ ...stayOf(place, 1, 4), confirm: true });
    await client.reservation.create(stayOf(place, 2, 3));
    await client.room.block({ roomId: roomOf(place, 3), fromDate: daysFromNow(3), reason: 'Tile' });

    const grid = await client.calendar.grid({
      propertyId: place.property.id,
      from: daysFromNow(1),
      to: daysFromNow(8),
    });

    const { roomTypes } = await client.report.saleable(week(place));

    expect(roomTypes.flatMap((type) => type.nights)).toEqual(
      grid.nights.map(({ roomTypeId: _type, ...night }) => night),
    );
  });

  it('covers at most 366 nights', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const from = daysFromNow(1);

    const year = await client.report.saleable({
      propertyId: place.property.id,
      from,
      to: daysFromNow(366),
    });

    expect(year.roomTypes[0]?.nights).toHaveLength(366);
    await expect(
      client.report.saleable({ propertyId: place.property.id, from, to: daysFromNow(367) }),
    ).rejects.toMatchObject({ code: 'TOO_MANY_DAYS', data: { max: 366 } });
  });

  it('refuses a range that ends before it starts as bad input, not as too long', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);

    await expect(
      client.report.saleable({
        propertyId: place.property.id,
        from: daysFromNow(5),
        to: daysFromNow(4),
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('lets in report or reservation readers and refuses the rest and another organisation', async () => {
    const org = newOrg();
    const place = await hotel(clientAs(org), 1);

    await expect(
      clientAs(org, [PERMISSIONS.reservationView]).report.saleable(week(place)),
    ).resolves.toMatchObject({ roomTypes: [{ name: 'Standard' }] });
    await expect(
      clientAs(org, [PERMISSIONS.reportView]).report.saleable(week(place)),
    ).resolves.toMatchObject({ roomTypes: [{ name: 'Standard' }] });
    await expect(
      clientAs(org, roleOf('housekeeper')).report.saleable(week(place)),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(clientAs(newOrg()).report.saleable(week(place))).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
