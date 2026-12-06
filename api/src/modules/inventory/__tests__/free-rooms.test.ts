import { describe, expect, it } from 'vite-plus/test';
import { clientAs, daysFromNow, hotel, letHoldsRunOut, newOrg, stayOf } from '#/test/helpers.ts';

// The room pickers ask once per form for every room of the property and the nights each is busy,
// so a draft can leave out rooms other rows took without asking the server per row.

describe('availability.rooms', () => {
  it('says when a held room frees up, and frees it then', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const roomId = place.rooms[0]?.id ?? '';
    const range = { propertyId: place.property.id, from: daysFromNow(1), to: daysFromNow(3) };

    await client.reservation.create({ ...stayOf(place, 1, 3), roomId });

    const held = await client.availability.rooms(range);

    expect(held.rooms).toMatchObject([{ id: roomId, busy: [{ from: daysFromNow(1) }] }]);
    expect(held.nextChangeIn).toBeGreaterThan(0);

    await letHoldsRunOut(org);

    await expect(client.availability.rooms(range)).resolves.toEqual({
      rooms: [expect.objectContaining({ id: roomId, busy: [] })],
      nextChangeIn: null,
    });
  });

  it('waits only for holds on rooms it lists', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);
    const roomId = place.rooms[0]?.id ?? '';
    const range = { propertyId: place.property.id, from: daysFromNow(1), to: daysFromNow(3) };

    const edited = await client.reservation.create({ ...stayOf(place, 1, 3), roomId });
    await client.reservation.create({ ...stayOf(place, 1, 3), roomId: null });

    // The form editing the held room and a hold with no room change no room in the list.
    const { rooms, nextChangeIn } = await client.availability.rooms({
      ...range,
      except: [edited.id],
    });

    expect(rooms.every((room) => room.busy.length === 0)).toBe(true);
    expect(nextChangeIn).toBeNull();
    expect((await client.availability.search(stayOf(place, 1, 3))).nextChangeIn).toBeGreaterThan(0);
  });

  it('names the nights each room is booked or blocked, as a half-open range', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 4);
    const [booked, blocked, held, free] = place.rooms;

    const reservation = await client.reservation.create({
      ...stayOf(place, 2, 4),
      roomId: booked?.id,
      confirm: true,
    });

    await client.room.block({
      roomId: blocked?.id ?? '',
      kind: 'out_of_order',
      fromDate: daysFromNow(3),
    });
    await client.reservation.create({ ...stayOf(place, 1, 3), roomId: held?.id });
    await letHoldsRunOut(org);

    const { rooms, nextChangeIn } = await client.availability.rooms({
      propertyId: place.property.id,
      from: daysFromNow(0),
      to: daysFromNow(6),
    });

    expect(nextChangeIn).toBeNull();

    expect(rooms).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: booked?.id,
          roomTypeId: place.roomType.id,
          busy: [
            {
              from: daysFromNow(2),
              to: daysFromNow(4),
              reservationId: reservation.id,
              number: reservation.number,
            },
          ],
        }),
        expect.objectContaining({
          id: blocked?.id,
          busy: [{ from: daysFromNow(3), to: null, reservationId: null, number: null }],
        }),
        // An expired hold gives its room back.
        expect.objectContaining({ id: held?.id, busy: [] }),
        expect.objectContaining({ id: free?.id, busy: [] }),
      ]),
    );
    expect(rooms).toHaveLength(4);
  });

  it('leaves out bookings outside the dates and the ones the form is editing', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const roomId = place.rooms[0]?.id;

    const before = await client.reservation.create({
      ...stayOf(place, 1, 3),
      roomId,
      confirm: true,
    });

    const editing = await client.reservation.create({
      ...stayOf(place, 3, 5),
      roomId,
      confirm: true,
    });

    // The stay checking out on the day the range starts does not block it.
    const range = { propertyId: place.property.id, from: daysFromNow(3), to: daysFromNow(6) };

    await expect(client.availability.rooms(range)).resolves.toMatchObject({
      rooms: [{ id: roomId, busy: [{ reservationId: editing.id }] }],
    });
    await expect(
      client.availability.rooms({ ...range, except: [editing.id] }),
    ).resolves.toMatchObject({ rooms: [{ id: roomId, busy: [] }] });
    expect(before.roomId).toBe(roomId);
  });

  it('lists only sellable rooms of the type asked for', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);

    const suite = await client.roomType.create({
      propertyId: place.property.id,
      code: 'STE',
      name: 'Suite',
    });

    await client.room.create({
      propertyId: place.property.id,
      roomTypeId: suite.id,
      number: '900',
    });
    await client.room.update({ id: place.rooms[1]?.id ?? '', sellable: false });

    const { rooms } = await client.availability.rooms({
      propertyId: place.property.id,
      from: daysFromNow(0),
      to: daysFromNow(1),
      roomTypeId: place.roomType.id,
    });

    expect(rooms.map((room) => room.id)).toEqual([place.rooms[0]?.id]);
  });

  it('is refused for a property the member may not work in', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);

    await expect(
      clientAs(newOrg()).availability.rooms({
        propertyId: place.property.id,
        from: daysFromNow(0),
        to: daysFromNow(1),
      }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('needs the reservation view, since it names the bookings in each room', async () => {
    const org = newOrg();
    const place = await hotel(clientAs(org), 1);
    const cleaner = clientAs(org, ['pms.property.view', 'pms.housekeeping.view']);

    await expect(
      cleaner.availability.rooms({
        propertyId: place.property.id,
        from: daysFromNow(0),
        to: daysFromNow(1),
      }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED', data: { permission: 'pms.reservation.view' } });
  });
});

describe('room refusals name the room', () => {
  it('says which room another booking took, so the form can mark that choice', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);
    const room = place.rooms[0];

    const first = await client.reservation.create({
      ...stayOf(place, 1, 3),
      roomId: room?.id,
      confirm: true,
    });

    await expect(
      client.reservation.create({ ...stayOf(place, 2, 4), roomId: room?.id }),
    ).rejects.toMatchObject({
      code: 'ROOM_TAKEN',
      data: { roomId: room?.id, room: room?.number, reservationId: first.id, number: first.number },
    });

    await client.room.block({
      roomId: room?.id ?? '',
      kind: 'out_of_order',
      fromDate: daysFromNow(5),
    });
    await expect(
      client.reservation.create({ ...stayOf(place, 5, 6), roomId: room?.id }),
    ).rejects.toMatchObject({
      code: 'ROOM_BLOCKED',
      data: { roomId: room?.id, room: room?.number },
    });
  });
});

describe('availability.search', () => {
  it('counts the edited reservation’s own room type as free for it', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const editing = await client.reservation.create({ ...stayOf(place, 1, 3), confirm: true });

    const search = { ...stayOf(place, 1, 3), roomTypeId: place.roomType.id };

    await expect(client.availability.search(search)).resolves.toMatchObject({
      items: [{ available: 0 }],
    });
    await expect(
      client.availability.search({ ...search, exceptReservationId: editing.id }),
    ).resolves.toMatchObject({ items: [{ available: 1 }] });
  });
});
