import { describe, expect, it } from 'vite-plus/test';
import { addDays } from '#/lib/dates.ts';
import {
  auditOf,
  type Client,
  clientAs,
  guest,
  type Hotel,
  hotel,
  newOrg,
  stayOf,
} from '#/test/helpers.ts';

const today = new Date().toISOString().slice(0, 10);

const ARCHIVED = JSON.stringify({
  match: 'all',
  rules: [{ path: 'subject.archived', op: 'eq', value: true }],
});

/** A stay from the old system in the hotel's first room: gone, or still in house. */
const oldStay = (place: Hotel, inHouse = false) => {
  const status: 'checked_in' | 'checked_out' = inHouse ? 'checked_in' : 'checked_out';

  return {
    externalReference: inHouse ? 'in-house' : 'past',
    propertyId: place.property.id,
    roomTypeId: place.roomType.id,
    ratePlanId: place.plan.id,
    roomId: place.rooms[0]?.id ?? null,
    checkIn: addDays(today, inHouse ? -1 : -30),
    checkOut: addDays(today, inHouse ? 2 : -28),
    status,
    totalAmount: 200_000,
    createdAt: `${addDays(today, -40)}T09:00:00Z`,
    confirmedAt: `${addDays(today, -39)}T09:00:00Z`,
    checkedInAt: `${addDays(today, inHouse ? -1 : -30)}T14:00:00Z`,
    checkedOutAt: inHouse ? null : `${addDays(today, -28)}T11:00:00Z`,
    guests: [guest],
  };
};

const numbers = async (client: Client, propertyId: string, filter?: string) =>
  (await client.room.list({ propertyId, filter })).items.map(({ number }) => number);

const firstRoom = (place: Hotel) => place.rooms[0]?.id ?? '';

describe('removing a room', () => {
  it('deletes a room nothing ever used', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const id = firstRoom(place);

    await expect(client.room.remove({ id })).resolves.toEqual({ id, deleted: true });
    await expect(client.room.get({ id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await numbers(client, place.property.id, ARCHIVED)).toEqual([]);
    expect((await auditOf(org)).filter(({ target_id }) => target_id === id)).toMatchObject([
      { action: 'pms.room.deleted' },
    ]);
  });

  it('keeps a never-used room when explicitly archived', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const id = firstRoom(place);

    await client.room.archive({ id });
    const archived = await client.room.get({ id });

    expect(archived.archivedAt).toBeInstanceOf(Date);
    expect(archived.sellable).toBe(false);
    expect(await numbers(client, place.property.id)).toEqual(['102']);
    expect(await numbers(client, place.property.id, ARCHIVED)).toEqual(['101']);

    await client.room.archive({ id });
    expect((await client.room.get({ id })).archivedAt).toEqual(archived.archivedAt);
    expect((await auditOf(org)).filter(({ target_id }) => target_id === id)).toMatchObject([
      { action: 'pms.room.archived' },
    ]);
  });

  it('archives a room with history: it stops selling and leaves the lists, its bookings keep it', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const propertyId = place.property.id;
    const id = firstRoom(place);
    const past = await client.reservation.import(oldStay(place));

    await expect(client.room.remove({ id })).resolves.toEqual({ id, deleted: false });
    await expect(client.room.remove({ id })).resolves.toEqual({ id, deleted: false });

    const archived = await client.room.get({ id });

    expect(archived.archivedAt).toBeInstanceOf(Date);
    expect(archived.sellable).toBe(false);
    expect(await numbers(client, propertyId)).toEqual(['102']);
    expect(await numbers(client, propertyId, ARCHIVED)).toEqual(['101']);

    const grid = await client.calendar.grid({ propertyId, from: today, to: addDays(today, 7) });

    expect(grid.rooms.map(({ number }) => number)).toEqual(['102']);
    await expect(client.reservation.get({ id: past.id })).resolves.toMatchObject({
      roomId: id,
      roomNumber: '101',
    });

    await expect(client.room.update({ id, floor: '2' })).rejects.toMatchObject({
      code: 'ROOM_ARCHIVED',
    });
    // Its number is free for a new room.
    await expect(
      client.room.create({ propertyId, roomTypeId: place.roomType.id, number: '101' }),
    ).resolves.toMatchObject({ number: '101', archivedAt: null });

    expect((await auditOf(org)).filter(({ target_id }) => target_id === id)).toMatchObject([
      { action: 'pms.room.archived' },
    ]);
  });

  it.each(['remove', 'archive'] as const)(
    '%s refuses a booked or occupied room',
    async (action) => {
      const client = clientAs(newOrg());
      const place = await hotel(client);
      const id = firstRoom(place);

      const booked = await client.reservation.create({
        ...stayOf(place, 3, 5),
        roomId: id,
        confirm: true,
      });

      await expect(client.room[action]({ id })).rejects.toMatchObject({
        code: 'ROOM_RESERVED',
        data: { reservationId: booked.id },
      });

      await client.reservation.cancel({ id: booked.id, reason: 'Plans changed' });
      await client.reservation.import(oldStay(place, true));

      await expect(client.room[action]({ id })).rejects.toMatchObject({ code: 'ROOM_OCCUPIED' });
      await expect(client.room.get({ id })).resolves.toMatchObject({ archivedAt: null });
    },
  );

  it('keeps the room sellable if archiving it would overbook its type', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const id = firstRoom(place);

    await client.reservation.create({ ...stayOf(place, 3, 5), confirm: true });

    await expect(client.room.archive({ id })).rejects.toMatchObject({ code: 'NO_AVAILABILITY' });
    await expect(client.room.get({ id })).resolves.toMatchObject({
      archivedAt: null,
      sellable: true,
    });
  });

  it.each(['remove', 'archive'] as const)(
    '%s requires room management in the organisation',
    async (action) => {
      const org = newOrg();
      const place = await hotel(clientAs(org));
      const id = firstRoom(place);

      await expect(clientAs(org, ['pms.property.view']).room[action]({ id })).rejects.toMatchObject(
        {
          code: 'NOT_ALLOWED',
        },
      );
      await expect(clientAs(newOrg()).room[action]({ id })).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      await expect(clientAs(org).room.get({ id })).resolves.toMatchObject({ id });
    },
  );
});
