import { describe, expect, it } from 'vite-plus/test';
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

// The pickers outside group bookings offer what `availability.rooms` says is free for the stay:
// every room they offer is one the server takes, and every room they leave out it refuses.

const offered = async (
  client: Client,
  place: Hotel,
  checkIn: number,
  checkOut: number,
  except: string[] = [],
) =>
  (
    await client.availability.rooms({
      propertyId: place.property.id,
      from: daysFromNow(checkIn),
      to: daysFromNow(checkOut),
      roomTypeId: place.roomType.id,
      except,
    })
  ).rooms
    .filter((room) => !room.busy.length)
    .map((room) => room.id);

const roomIds = (place: Hotel) => place.rooms.map((room) => room.id);

describe('room choices outside group bookings', () => {
  it('a new reservation is offered a room freed on its arrival day, not one booked over it', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);
    const [booked, other] = roomIds(place);

    await client.reservation.create({ ...stayOf(place, 2, 4), roomId: booked, confirm: true });

    expect(await offered(client, place, 3, 5)).toEqual([other]);
    await expect(
      client.reservation.create({ ...stayOf(place, 3, 5), roomId: booked }),
    ).rejects.toMatchObject({ code: 'ROOM_TAKEN', data: { roomId: booked } });

    expect(await offered(client, place, 4, 6)).toEqual([booked, other]);
    await expect(
      client.reservation.create({ ...stayOf(place, 4, 6), roomId: booked }),
    ).resolves.toMatchObject({ roomId: booked });
  });

  it('room assign offers the reservation its own room and no room another booking holds', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 3);
    const [held, own, free] = roomIds(place);

    await client.reservation.create({ ...stayOf(place, 2, 4), roomId: held, confirm: true });

    const editing = await client.reservation.create({
      ...stayOf(place, 2, 4),
      roomId: own,
      confirm: true,
    });

    expect(await offered(client, place, 2, 4, [editing.id])).toEqual([own, free]);
    await expect(
      client.reservation.assignRoom({ id: editing.id, roomId: held ?? '' }),
    ).rejects.toMatchObject({ code: 'ROOM_TAKEN', data: { roomId: held } });
    await expect(
      client.reservation.assignRoom({ id: editing.id, roomId: free ?? '' }),
    ).resolves.toMatchObject({ roomId: free });
  });

  it('room move leaves out a room booked later in the rest of the stay', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 3);
    const [current, laterBooked, free] = roomIds(place);

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 3),
      roomId: current,
      guests: [guest],
      confirm: true,
    });

    const stay = await client.stay.checkIn({ reservationId: reservation.id });

    await client.reservation.create({ ...stayOf(place, 2, 4), roomId: laterBooked, confirm: true });

    expect(
      (await offered(client, place, 0, 3, [reservation.id])).filter((id) => id !== current),
    ).toEqual([free]);
    await expect(
      client.stay.move({ id: stay.id, roomId: laterBooked ?? '', reason: 'Noise' }),
    ).rejects.toMatchObject({ code: 'ROOM_TAKEN', data: { roomId: laterBooked } });
    await expect(
      client.stay.move({ id: stay.id, roomId: free ?? '', reason: 'Noise' }),
    ).resolves.toBeDefined();
  });

  it('editing a reservation keeps its own room on offer for its new dates', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);
    const [room, spare] = roomIds(place);

    const editing = await client.reservation.create({
      ...stayOf(place, 1, 3),
      roomId: room,
      confirm: true,
    });

    expect(await offered(client, place, 2, 4)).toEqual([spare]);
    expect(await offered(client, place, 2, 4, [editing.id])).toEqual([room, spare]);
    await expect(
      client.reservation.modify({
        id: editing.id,
        checkIn: daysFromNow(2),
        checkOut: daysFromNow(4),
      }),
    ).resolves.toMatchObject({ roomId: room });

    await client.reservation.create({ ...stayOf(place, 5, 7), roomId: room, confirm: true });

    expect(await offered(client, place, 4, 6, [editing.id])).toEqual([spare]);
    await expect(
      client.reservation.modify({
        id: editing.id,
        checkIn: daysFromNow(4),
        checkOut: daysFromNow(6),
      }),
    ).rejects.toMatchObject({ code: 'ROOM_TAKEN', data: { roomId: room } });
  });

  it('two desks booking one room: one gets it, the other is told which room', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 3);
    const [taken, other, spare] = roomIds(place);

    await client.reservation.create({ ...stayOf(place, 3, 5), roomId: other, confirm: true });

    const results = await Promise.allSettled(
      [1, 2].map(() => client.reservation.create({ ...stayOf(place, 3, 5), roomId: taken })),
    );

    const refused = results.find((result) => result.status === 'rejected');

    expect(results.map((result) => result.status).toSorted()).toEqual(['fulfilled', 'rejected']);
    // The other desk hears which room went, so it can pick another and keep the rest.
    expect(refused?.reason).toMatchObject({
      code: 'ROOM_TAKEN',
      data: { roomId: taken, room: '101' },
    });
    expect(await offered(client, place, 3, 5)).toEqual([spare]);
  });
});
