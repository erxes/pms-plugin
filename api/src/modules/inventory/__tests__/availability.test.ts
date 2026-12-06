import { describe, expect, it } from 'vite-plus/test';
import { depositPlan } from '#/test/booking.ts';
import {
  clientAs,
  type Client,
  daysFromNow,
  eventsOf,
  type Hotel,
  hotel,
  letHoldsRunOut,
  newOrg,
  NIGHT,
  stayOf,
} from '#/test/helpers.ts';

const full = { code: 'NO_AVAILABILITY' };

const freeOn = async (client: Client, place: Hotel, checkIn: number, checkOut: number) => {
  const { items } = await client.availability.search(stayOf(place, checkIn, checkOut));

  return items[0]?.available;
};

const alreadyTrading = async (client: Client, place: Hotel) => {
  await client.reservation.create({ ...stayOf(place, 20, 21), confirm: true });
  await Promise.all([1, 2, 3].map(() => freeOn(client, place, 5, 7)));
};

describe('availability', () => {
  it('counts a stay on its nights, not on the day the guest leaves', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);

    await client.reservation.create({ ...stayOf(place, 10, 12), confirm: true });

    expect(await freeOn(client, place, 9, 10)).toBe(1);
    expect(await freeOn(client, place, 10, 11)).toBe(0);
    expect(await freeOn(client, place, 11, 12)).toBe(0);
    expect(await freeOn(client, place, 12, 14)).toBe(1);
    expect(await freeOn(client, place, 8, 11)).toBe(0);

    await expect(
      client.reservation.create({ ...stayOf(place, 12, 13), confirm: true }),
    ).resolves.toMatchObject({ status: 'confirmed' });
  });

  it('prices each night from the rate plan', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);

    await client.rate.create({
      ratePlanId: place.plan.id,
      roomTypeId: place.roomType.id,
      amount: 150_000,
      dateFrom: daysFromNow(21),
      dateTo: daysFromNow(21),
    });

    const { price, available } = await client.accommodation.quote(stayOf(place, 20, 23));

    expect(available).toBe(1);
    expect(price.nights.map((night) => night.price)).toEqual([NIGHT, 150_000, NIGHT]);
    expect(price.total).toBe(350_000);
  });

  it('sells a room type without naming the room, and never more than it has', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);
    const stay = { ...stayOf(place, 5, 8), confirm: true };

    const first = await client.reservation.create(stay);

    expect(first.roomId).toBeNull();
    await client.reservation.create(stay);
    await expect(client.reservation.create(stay)).rejects.toMatchObject({
      ...full,
      message: `No Standard room is free on ${daysFromNow(5)} and 2 more nights`,
      data: { nights: [daysFromNow(5), daysFromNow(6), daysFromNow(7)] },
    });
  });

  it('gives the last room to one of two bookings made at the same moment', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const stay = stayOf(place, 5, 7);
    const { ratePlanId, ...dates } = stay;

    await alreadyTrading(client, place);

    const results = await Promise.allSettled([
      client.reservation.create(stay),
      client.inventoryHold.create(dates),
      client.reservation.create(stay),
      client.inventoryHold.create(dates),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);

    for (const result of results.filter((entry) => entry.status === 'rejected')) {
      expect(result.reason).toMatchObject(full);
    }

    expect(await freeOn(client, place, 5, 7)).toBe(0);
  });

  it('never puts two overlapping stays in one room', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);
    const roomId = place.rooms[0]?.id ?? '';

    await alreadyTrading(client, place);

    const results = await Promise.allSettled([
      client.reservation.create({ ...stayOf(place, 5, 8), roomId }),
      client.reservation.create({ ...stayOf(place, 7, 9), roomId }),
    ]);

    const booked = results.find((result) => result.status === 'fulfilled')?.value;

    expect(results.map((result) => result.status).toSorted()).toEqual(['fulfilled', 'rejected']);
    expect(results.find((result) => result.status === 'rejected')?.reason).toMatchObject({
      code: 'ROOM_TAKEN',
      data: { reservationId: booked?.id, number: booked?.number },
    });
  });

  it('keeps a held room until the hold runs out', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const { ratePlanId, ...dates } = stayOf(place, 5, 7);

    const hold = await client.inventoryHold.create({ ...dates, idempotencyKey: 'cart-0001' });
    const again = await client.inventoryHold.create({ ...dates, idempotencyKey: 'cart-0001' });

    expect(again.id).toBe(hold.id);
    expect(await freeOn(client, place, 5, 7)).toBe(0);
    await expect(client.inventoryHold.create(dates)).rejects.toMatchObject(full);

    await letHoldsRunOut(org);

    expect(await freeOn(client, place, 5, 7)).toBe(1);
    await expect(
      client.reservation.create({ ...dates, ratePlanId, holdId: hold.id }),
    ).rejects.toMatchObject({ code: 'HOLD_GONE' });
  });

  it('turns a hold into a reservation without taking a second room', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const { ratePlanId, ...dates } = stayOf(place, 5, 7);
    const hold = await client.inventoryHold.create(dates);

    const reservation = await client.inventoryHold.confirm({ id: hold.id, ratePlanId });

    expect(reservation).toMatchObject({ status: 'confirmed', checkIn: dates.checkIn });
    expect(await freeOn(client, place, 5, 7)).toBe(0);
    await expect(client.inventoryHold.get({ id: hold.id })).resolves.toMatchObject({
      status: 'confirmed',
      reservationId: reservation.id,
    });
    expect((await eventsOf(org)).map((event) => event.type)).toEqual(
      expect.arrayContaining([
        'pms.inventory_hold.created',
        'pms.inventory_hold.confirmed',
        'pms.reservation.created',
        'pms.reservation.confirmed',
      ]),
    );
  });

  it('frees the room of an unconfirmed reservation whose hold ran out', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const pending = await client.reservation.create(stayOf(place, 5, 7));

    expect(pending.status).toBe('pending');
    expect(await freeOn(client, place, 5, 7)).toBe(0);

    await letHoldsRunOut(org);

    expect(await freeOn(client, place, 5, 7)).toBe(1);
    await client.reservation.create({ ...stayOf(place, 5, 7), confirm: true });
    await expect(client.reservation.confirm({ id: pending.id })).rejects.toMatchObject(full);
  });

  it('takes an out-of-order room off sale, but not a dirty one', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);
    const [first, second] = place.rooms;

    await client.room.setStatus({ id: first?.id ?? '', status: 'vacant_dirty' });

    expect(await freeOn(client, place, 5, 7)).toBe(2);

    await client.room.block({
      roomId: second?.id ?? '',
      fromDate: daysFromNow(5),
      toDate: daysFromNow(6),
      reason: 'Broken shower',
    });

    expect(await freeOn(client, place, 5, 6)).toBe(1);
    expect(await freeOn(client, place, 6, 7)).toBe(2);
    await expect(
      client.reservation.create({ ...stayOf(place, 5, 6), roomId: second?.id, confirm: true }),
    ).rejects.toMatchObject({
      code: 'ROOM_BLOCKED',
      message: `Room ${second?.number} is out of order from ${daysFromNow(5)}`,
    });
  });

  it('will not take off sale a room that bookings without a room still need', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const roomId = place.rooms[0]?.id ?? '';

    const needed = {
      ...full,
      message: `Bookings need every ${place.roomType.name} room on ${daysFromNow(6)}`,
      data: { nights: [daysFromNow(6)] },
    };

    await client.reservation.create({ ...stayOf(place, 5, 7), confirm: true });

    await expect(
      client.room.block({
        roomId,
        fromDate: daysFromNow(6),
        toDate: daysFromNow(9),
        reason: 'Paint',
      }),
    ).rejects.toMatchObject(needed);
    await expect(client.room.block({ roomId, fromDate: daysFromNow(3) })).rejects.toMatchObject({
      ...full,
      message: `Bookings need every ${place.roomType.name} room on ${daysFromNow(5)} and 1 more night`,
      data: { nights: [daysFromNow(5), daysFromNow(6)] },
    });
    await expect(
      client.maintenance.create({
        propertyId: place.property.id,
        roomId,
        description: 'The shower leaks',
        plannedStart: daysFromNow(6),
        outOfOrder: true,
      }),
    ).rejects.toMatchObject(full);
    await expect(client.room.update({ id: roomId, sellable: false })).rejects.toMatchObject(full);

    const deluxe = await client.roomType.create({
      propertyId: place.property.id,
      code: 'DLX',
      name: 'Deluxe',
    });

    await expect(client.room.update({ id: roomId, roomTypeId: deluxe.id })).rejects.toMatchObject(
      full,
    );

    const { items } = await client.availability.search(stayOf(place, 5, 7));

    expect(items[0]?.nights.map((night) => night.available)).toEqual([0, 0]);
    await expect(
      client.room.block({ roomId, fromDate: daysFromNow(3), toDate: daysFromNow(5) }),
    ).resolves.toMatchObject({ roomId, toDate: daysFromNow(5) });
    await expect(
      client.room.block({ roomId, fromDate: daysFromNow(7), toDate: daysFromNow(9) }),
    ).resolves.toMatchObject({ roomId });
  });

  it('takes a spare room off sale while another room covers the bookings', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);
    const [first, second] = place.rooms;

    await client.reservation.create({ ...stayOf(place, 5, 7), confirm: true });
    await client.room.block({ roomId: first?.id ?? '', fromDate: daysFromNow(5) });

    expect(await freeOn(client, place, 5, 7)).toBe(0);
    await expect(
      client.room.block({ roomId: second?.id ?? '', fromDate: daysFromNow(5) }),
    ).rejects.toMatchObject(full);
    await expect(
      client.room.block({
        roomId: first?.id ?? '',
        fromDate: daysFromNow(6),
        toDate: daysFromNow(7),
      }),
    ).resolves.toMatchObject({ roomId: first?.id });
  });

  it('offers no rooms for a check-in before today', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);

    const past = { code: 'CHECK_IN_PAST', data: { today: daysFromNow(0) } };

    await expect(client.availability.search(stayOf(place, -1, 1))).rejects.toMatchObject(past);
    await expect(client.accommodation.quote(stayOf(place, -2, -1))).rejects.toMatchObject(past);
    await expect(client.availability.search(stayOf(place, 0, 1))).resolves.toMatchObject({
      items: [{ available: 1 }],
    });
  });

  it('says a room type is too small for the party instead of failing the search', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);

    const family = await client.roomType.create({
      propertyId: place.property.id,
      code: 'FAM',
      name: 'Family',
      maxAdults: 4,
      maxChildren: 2,
      maxOccupancy: 4,
    });

    await client.rate.create({ ratePlanId: place.plan.id, roomTypeId: family.id, amount: NIGHT });

    const { items } = await client.availability.search({
      propertyId: place.property.id,
      checkIn: daysFromNow(5),
      checkOut: daysFromNow(6),
      adults: 2,
      children: 2,
    });

    const offer = (code: string) => items.find((item) => item.roomType.code === code)?.offers[0];

    expect(offer('FAM')).toMatchObject({ price: { roomTotal: NIGHT }, unavailable: null });
    expect(offer('STD')?.price).toBeNull();
    expect(offer('STD')?.unavailable).toContain('Standard takes up to 2 adults');
  });

  it('offers each rate plan with its deposit percent', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const plan = await depositPlan(client, place, 30);

    const { items } = await client.availability.search(stayOf(place, 5, 7));
    const percents = items[0]?.offers.map((offer) => [offer.ratePlanId, offer.depositPercent]);

    expect(Object.fromEntries(percents ?? [])).toEqual({ [plan.id]: 30, [place.plan.id]: 0 });
  });

  it('shows the calendar, with its guests and totals, only to those who may see reservations', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const range = { propertyId: place.property.id, from: daysFromNow(0), to: daysFromNow(7) };

    await client.reservation.create({ ...stayOf(place, 1, 2), confirm: true });

    const cleaner = clientAs(org, [
      'pms.property.view',
      'pms.housekeeping.view',
      'pms.housekeeping.work',
    ]);

    await expect(cleaner.calendar.grid(range)).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: 'pms.reservation.view' },
    });
    await expect(
      clientAs(org, ['pms.reservation.view']).calendar.grid(range),
    ).resolves.toMatchObject({ reservations: [{ status: 'confirmed' }], stays: [] });
  });
});
