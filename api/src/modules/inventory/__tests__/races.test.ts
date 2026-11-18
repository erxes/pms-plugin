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
});
