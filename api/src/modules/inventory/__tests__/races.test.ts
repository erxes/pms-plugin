import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { reservations } from '#/db/schema/reservations.ts';
import {
  clientAs,
  type Client,
  daysFromNow,
  guest,
  type Hotel,
  hotel,
  newOrg,
  NIGHT,
  stayOf,
} from '#/test/helpers.ts';

// Two desks changing inventory at the same moment: the room type lock lets one through.

const outcomes = (results: PromiseSettledResult<unknown>[]) =>
  results.map((result) => result.status).toSorted();

const refusal = (results: PromiseSettledResult<unknown>[]): unknown =>
  results.find((result): result is PromiseRejectedResult => result.status === 'rejected')?.reason;

const freeOn = async (client: Client, place: Hotel, checkIn: number, checkOut: number) =>
  (await client.availability.search(stayOf(place, checkIn, checkOut))).items[0]?.available;

const inHouse = async (client: Client, place: Hotel, roomIndex: number) => {
  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 2),
    roomId: place.rooms[roomIndex]?.id,
    guests: [guest],
    confirm: true,
  });

  return client.stay.checkIn({ reservationId: reservation.id });
};

/** A second room type with one room and a price, so one key can be sent for two types. */
const secondType = async (client: Client, place: Hotel) => {
  const roomType = await client.roomType.create({
    propertyId: place.property.id,
    code: 'DLX',
    name: 'Deluxe',
  });

  await client.room.create({
    propertyId: place.property.id,
    roomTypeId: roomType.id,
    number: '201',
  });
  await client.rate.create({ ratePlanId: place.plan.id, roomTypeId: roomType.id, amount: NIGHT });

  return roomType;
};

const ROUNDS = 8;

describe('inventory races', () => {
  it('gives the last room to a new booking or to a date change, never both', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const moving = await client.reservation.create({ ...stayOf(place, 5, 7), confirm: true });

    const results = await Promise.allSettled([
      client.reservation.modify({
        id: moving.id,
        checkIn: daysFromNow(8),
        checkOut: daysFromNow(10),
      }),
      client.reservation.create({ ...stayOf(place, 8, 10), confirm: true }),
    ]);

    expect(outcomes(results)).toEqual(['fulfilled', 'rejected']);
    expect(refusal(results)).toMatchObject({ code: 'NO_AVAILABILITY' });
    expect(await freeOn(client, place, 8, 10)).toBe(0);
  });

  it('either blocks the last room or books it, never both', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const roomId = place.rooms[0]?.id ?? '';

    const results = await Promise.allSettled([
      client.room.block({
        roomId,
        fromDate: daysFromNow(5),
        toDate: daysFromNow(7),
        reason: 'Paint',
      }),
      client.reservation.create({ ...stayOf(place, 5, 7), confirm: true }),
    ]);

    expect(outcomes(results)).toEqual(['fulfilled', 'rejected']);
    expect(refusal(results)).toMatchObject({ code: 'NO_AVAILABILITY' });
    expect(await freeOn(client, place, 5, 7)).toBe(0);
  });

  it('assigns one room to only one of two bookings asking for it at once', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);
    const roomId = place.rooms[0]?.id ?? '';

    const [first, second] = await Promise.all(
      [1, 2].map(() => client.reservation.create({ ...stayOf(place, 5, 7), confirm: true })),
    );

    const results = await Promise.allSettled(
      [first, second].map((reservation) =>
        client.reservation.assignRoom({ id: reservation?.id ?? '', roomId }),
      ),
    );

    expect(outcomes(results)).toEqual(['fulfilled', 'rejected']);
    expect(refusal(results)).toMatchObject({ code: 'ROOM_TAKEN' });
  });

  it('moves only one of two guests into the same free room', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 3);
    const stays = [await inHouse(client, place, 0), await inHouse(client, place, 1)];
    const roomId = place.rooms[2]?.id ?? '';

    const results = await Promise.allSettled(
      stays.map((stay) => client.stay.move({ id: stay.id, roomId, reason: 'Upgrade' })),
    );

    expect(outcomes(results)).toEqual(['fulfilled', 'rejected']);
    expect(refusal(results)).toMatchObject({ code: 'ROOM_TAKEN' });
  });

  it('has the database refuse two kept reservations in one room on the same night', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);
    const [roomA, roomB] = place.rooms.map((room) => room.id);

    const first = await client.reservation.create({
      ...stayOf(place, 5, 8),
      roomId: roomA,
      confirm: true,
    });

    const second = await client.reservation.create({
      ...stayOf(place, 7, 9),
      roomId: roomB,
      confirm: true,
    });

    // A write that skips the room type lock, as a bug would.
    const moveSecond = () =>
      withOrg(org, (tx) =>
        tx.update(reservations).set({ roomId: roomA }).where(eq(reservations.id, second.id)),
      );

    await expect(moveSecond()).rejects.toMatchObject({
      cause: { code: '23P01', constraint: 'pms_reservations_room_no_overlap' },
    });

    await client.reservation.cancel({ id: first.id, reason: 'Plans changed' });

    await expect(moveSecond()).resolves.toBeDefined();
  });

  it('answers one reservation when one idempotency key is sent at once for two room types', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const other = await secondType(client, place);

    for (let round = 0; round < ROUNDS; round += 1) {
      const booking = {
        ...stayOf(place, 5 + round, 6 + round),
        idempotencyKey: `cart-000${round}`,
      };

      const [first, second] = await Promise.all([
        client.reservation.create(booking),
        client.reservation.create({ ...booking, roomTypeId: other.id }),
      ]);

      expect(second.id).toBe(first.id);
    }

    await expect(client.reservation.list({ propertyId: place.property.id })).resolves.toMatchObject(
      {
        items: { length: ROUNDS },
      },
    );
  });

  it('answers one hold when one idempotency key is sent at once for two room types', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const other = await secondType(client, place);

    for (let round = 0; round < ROUNDS; round += 1) {
      const { ratePlanId, roomTypeId, ...dates } = stayOf(place, 5 + round, 6 + round);
      const hold = { ...dates, idempotencyKey: `cart-000${round}` };

      const [first, second] = await Promise.all([
        client.inventoryHold.create({ ...hold, roomTypeId }),
        client.inventoryHold.create({ ...hold, roomTypeId: other.id }),
      ]);

      expect(second.id).toBe(first.id);

      // One room of the two types is kept, not one of each.
      const { items } = await client.availability.search(dates);

      expect(items.map((item) => item.available).toSorted((a, b) => a - b)).toEqual([0, 1]);
    }
  });
});
