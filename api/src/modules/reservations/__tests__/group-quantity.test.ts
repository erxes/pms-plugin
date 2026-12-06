import { randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { reservationGuests } from '#/db/schema/reservations.ts';
import {
  clientAs,
  type Client,
  hotel,
  type Hotel,
  letHoldsRunOut,
  newOrg,
  stayOf,
} from '#/test/helpers.ts';

const HOUR = 3_600_000;

const deadline = (hours = 24) => new Date(Date.now() + hours * HOUR).toISOString();

const linesOf = (place: Hotel, quantity: number) => [
  { roomTypeId: place.roomType.id, ratePlanId: place.plan.id, quantity, adults: 2, children: 0 },
];

const bookingOf = (place: Hotel, quantity = 20) => ({
  ...stayOf(place, 1, 3),
  groupName: 'Choir',
  rooms: linesOf(place, quantity),
  organizer: { firstName: 'Bat', phone: '99112233' },
});

const setUp = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client, 20);

  return { org, client, place };
};

const refOf = (place: Hotel, result: { groupId: string }) => ({
  propertyId: place.property.id,
  groupId: result.groupId,
});

/** One twin booked and confirmed outside the group, for the group's dates. */
const bookOneTwin = (client: Client, place: Hotel) =>
  client.reservation.create({ ...stayOf(place, 1, 3), confirm: true });

const freeTwins = async (client: Client, place: Hotel) =>
  (await client.availability.search(stayOf(place, 1, 3))).items[0]?.available;

describe('group booking by room quantity', () => {
  it('books twenty twin rooms from one line', async () => {
    const { org, client, place } = await setUp();
    const heldUntil = deadline();

    const result = await client.reservation.createGroup({
      ...bookingOf(place),
      stage: 'hold',
      heldUntil,
    });

    const { rooms } = await client.reservation.getGroup(refOf(place, result));
    expect(rooms).toHaveLength(20);

    for (const room of rooms) {
      expect(room).toMatchObject({ roomId: null, guestId: null, status: 'pending' });
      expect(room.heldUntil).toEqual(new Date(heldUntil));
    }

    const { items } = await client.reservation.list(refOf(place, result));
    const [organizer] = items;
    expect(organizer?.customerId).toEqual(expect.any(String));
    expect(new Set(items.map((item) => item.customerId))).toEqual(new Set([organizer?.customerId]));

    const linked = await withOrg(org, (tx) =>
      tx
        .select()
        .from(reservationGuests)
        .where(
          inArray(
            reservationGuests.reservationId,
            rooms.map((room) => room.id),
          ),
        ),
    );

    expect(linked).toHaveLength(0);
    expect(await freeTwins(client, place)).toBe(0);
  });

  it('an inquiry leaves every room free', async () => {
    const { client, place } = await setUp();
    const result = await client.reservation.createGroup({ ...bookingOf(place), stage: 'inquiry' });

    expect(await freeTwins(client, place)).toBe(20);
    const { rooms } = await client.reservation.getGroup(refOf(place, result));
    expect(rooms).toHaveLength(20);
    expect(rooms.every((room) => room.status === 'pending' && room.heldUntil === null)).toBe(true);
  });

  it('holding an inquiry refuses a partial group', async () => {
    const { client, place } = await setUp();
    const result = await client.reservation.createGroup({ ...bookingOf(place), stage: 'inquiry' });
    const group = refOf(place, result);
    await bookOneTwin(client, place);

    await expect(
      client.reservation.holdGroup({ ...group, heldUntil: deadline() }),
    ).rejects.toMatchObject({
      code: 'GROUP_SHORT',
      data: {
        shortages: [
          expect.objectContaining({ roomTypeId: place.roomType.id, needed: 20, available: 19 }),
        ],
      },
    });

    const { rooms } = await client.reservation.getGroup(group);
    expect(rooms.every((room) => room.status === 'pending' && room.heldUntil === null)).toBe(true);
    expect(await freeTwins(client, place)).toBe(19);
  });

  it('holds an inquiry and moves the deadline of a held group', async () => {
    const { client, place } = await setUp();
    const result = await client.reservation.createGroup({ ...bookingOf(place), stage: 'inquiry' });
    const group = refOf(place, result);
    const first = deadline(2);

    await expect(client.reservation.holdGroup({ ...group, heldUntil: first })).resolves.toEqual({
      count: 20,
      heldUntil: first,
    });
    expect(await freeTwins(client, place)).toBe(0);

    const later = deadline(30);
    await client.reservation.holdGroup({ ...group, heldUntil: later });
    const { rooms } = await client.reservation.getGroup(group);
    expect(rooms.every((room) => room.heldUntil?.getTime() === Date.parse(later))).toBe(true);
  });

  it('refuses a partial group at booking', async () => {
    const { client, place } = await setUp();
    await bookOneTwin(client, place);

    await expect(
      client.reservation.createGroup({ ...bookingOf(place), stage: 'confirm' }),
    ).rejects.toMatchObject({
      code: 'GROUP_SHORT',
      message:
        'Only 19 Standard rooms are free on ' +
        `${stayOf(place, 1, 3).checkIn}; the group needs 20. Nothing was booked.`,
    });
    expect((await client.reservation.list({})).items).toHaveLength(1);
  });

  it('confirms an expired hold only when the rooms are still free', async () => {
    const { org, client, place } = await setUp();

    const result = await client.reservation.createGroup({
      ...bookingOf(place),
      stage: 'hold',
      heldUntil: deadline(),
    });

    await letHoldsRunOut(org);
    await bookOneTwin(client, place);

    await expect(client.reservation.confirmGroup(refOf(place, result))).rejects.toMatchObject({
      code: 'GROUP_SHORT',
      data: { shortages: [expect.objectContaining({ needed: 20, available: 19 })] },
    });
  });

  it('refuses a deadline in the past or after check-out', async () => {
    const { client, place } = await setUp();
    const afterCheckOut = new Date(`${stayOf(place, 1, 4).checkOut}T00:00:00Z`).toISOString();

    for (const heldUntil of [deadline(-1), afterCheckOut]) {
      await expect(
        client.reservation.createGroup({ ...bookingOf(place), stage: 'hold', heldUntil }),
      ).rejects.toMatchObject({ code: 'HOLD_DEADLINE' });
    }

    await expect(
      client.reservation.createGroup({ ...bookingOf(place), stage: 'hold' }),
    ).rejects.toMatchObject({ code: 'HOLD_DEADLINE' });

    const result = await client.reservation.createGroup({ ...bookingOf(place), stage: 'inquiry' });
    await expect(
      client.reservation.holdGroup({ ...refOf(place, result), heldUntil: afterCheckOut }),
    ).rejects.toMatchObject({ code: 'HOLD_DEADLINE' });
  });

  it('refuses a quantity line naming a room', async () => {
    const { client, place } = await setUp();
    const line = { roomTypeId: place.roomType.id, ratePlanId: place.plan.id, quantity: 3 };

    await expect(
      client.reservation.createGroup({
        ...bookingOf(place),
        stage: 'inquiry',
        rooms: [{ ...line, roomId: place.rooms[0]?.id }],
      }),
    ).rejects.toMatchObject({ code: 'QUANTITY_WITH_ROOM' });
    await expect(
      client.reservation.createGroup({
        ...bookingOf(place),
        stage: 'inquiry',
        rooms: [{ ...line, guest: { firstName: 'Saraa' } }],
      }),
    ).rejects.toMatchObject({ code: 'QUANTITY_WITH_ROOM' });
    await expect(
      client.reservation.createGroup({ ...bookingOf(place, 1), stage: 'inquiry' }),
    ).rejects.toMatchObject({ code: 'GROUP_SIZE' });
    await expect(
      client.reservation.createGroup({
        ...bookingOf(place),
        stage: 'inquiry',
        rooms: [...linesOf(place, 40), ...linesOf(place, 11)],
      }),
    ).rejects.toMatchObject({ code: 'GROUP_SIZE' });
  });

  it('a repeated request returns the first group', async () => {
    const { client, place } = await setUp();
    const input = { ...bookingOf(place), stage: 'confirm' as const, idempotencyKey: randomUUID() };
    const first = await client.reservation.createGroup(input);

    await expect(client.reservation.createGroup(input)).resolves.toEqual(first);
    expect((await client.reservation.getGroup(refOf(place, first))).rooms).toHaveLength(20);
  });

  it('two desks hold the last rooms: one wins', async () => {
    const { client, place } = await setUp();

    const attempts = await Promise.allSettled([
      client.reservation.createGroup({
        ...bookingOf(place, 12),
        stage: 'hold',
        heldUntil: deadline(),
      }),
      client.reservation.createGroup({
        ...bookingOf(place, 10),
        stage: 'hold',
        heldUntil: deadline(),
      }),
    ]);

    expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
    const refused = attempts.find((attempt) => attempt.status === 'rejected');
    expect(refused?.reason).toMatchObject({ code: 'GROUP_SHORT' });
  });

  it('assigning one guest to room 202 leaves the rest unassigned', async () => {
    const { client, place } = await setUp();
    const result = await client.reservation.createGroup({ ...bookingOf(place), stage: 'confirm' });
    const group = refOf(place, result);

    const room202 = await client.room.create({
      propertyId: place.property.id,
      roomTypeId: place.roomType.id,
      number: '202',
    });

    const [first] = (await client.reservation.getGroup(group)).rooms;
    await client.reservation.setRoomingList({
      ...group,
      rooms: [{ id: first?.id ?? '', roomId: room202.id, guest: { firstName: 'Saraa' } }],
    });

    const { rooms } = await client.reservation.getGroup(group);
    expect(rooms.find((room) => room.id === first?.id)).toMatchObject({
      roomNumber: '202',
      guestName: 'Saraa',
    });
    expect(rooms).toHaveLength(20);
    expect(rooms.filter((room) => room.roomId === null)).toHaveLength(19);
  });
});
