import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { type Client, clientAs, type Hotel, hotel, newOrg, stayOf } from '#/test/helpers.ts';

// The database's clock decides when a hold stops keeping rooms. Tests move it by moving the
// stored deadlines back, as twenty minutes passing would.

const MINUTE = 60_000;

/** Whole minutes until the next hold runs out, as the API reports it. */
const minutesLeft = (ms: number | null) => (ms === null ? null : Math.ceil(ms / MINUTE));

const setUp = async (rooms = 1) => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client, rooms);

  return { org, client, place };
};

/** Every hold of the organisation runs out in this many minutes from now. */
const holdsEndIn = (org: string, minutes: number) =>
  withOrg(org, async (tx) => {
    await tx.execute(
      sql`update pms_reservations set held_until = now() + make_interval(mins => ${minutes})
        where held_until is not null`,
    );
    await tx.execute(
      sql`update pms_holds set expires_at = now() + make_interval(mins => ${minutes})`,
    );
  });

/** Twenty minutes pass: every stored deadline moves twenty minutes closer. */
const twentyMinutesPass = (org: string) =>
  withOrg(org, async (tx) => {
    await tx.execute(
      sql`update pms_reservations set held_until = held_until - interval '20 minutes'
        where held_until is not null`,
    );
    await tx.execute(sql`update pms_holds set expires_at = expires_at - interval '20 minutes'`);
  });

const gridOf = (client: Client, place: Hotel) => {
  const { checkIn, checkOut } = stayOf(place, 0, 5);

  return client.calendar.grid({ propertyId: place.property.id, from: checkIn, to: checkOut });
};

const freeOn = async (client: Client, place: Hotel) => {
  const { items, nextChangeIn } = await client.availability.search(stayOf(place, 1, 3));

  return { available: items[0]?.available, minutesLeft: minutesLeft(nextChangeIn) };
};

const gridFree = async (client: Client, place: Hotel) => {
  const grid = await gridOf(client, place);
  const night = stayOf(place, 1, 2).checkIn;

  return grid.nights.find((row) => row.night === night)?.available;
};

describe('a hold that runs out', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('frees a numbered room at its deadline and keeps the reservation as hold expired', async () => {
    const { org, client, place } = await setUp();

    const held = await client.reservation.create({
      ...stayOf(place, 1, 3),
      roomId: place.rooms[0]?.id ?? null,
    });

    await holdsEndIn(org, 20);

    // Before the deadline the calendar and the search show the room held.
    await expect(freeOn(client, place)).resolves.toEqual({ available: 0, minutesLeft: 20 });
    expect(await gridFree(client, place)).toBe(0);
    const before = await gridOf(client, place);
    expect(minutesLeft(before.nextChangeIn)).toBe(20);
    expect(before.reservations).toEqual([
      expect.objectContaining({ id: held.id, status: 'pending', holdExpired: false }),
    ]);
    // The reservation itself says when to look again.
    const shown = await client.reservation.get({ id: held.id });
    expect(minutesLeft(shown.nextChangeIn)).toBe(20);

    await twentyMinutesPass(org);

    // At the deadline both show it free, and nothing else is waiting to change.
    await expect(freeOn(client, place)).resolves.toEqual({ available: 1, minutesLeft: null });
    expect(await gridFree(client, place)).toBe(1);
    const after = await gridOf(client, place);
    expect(after.nextChangeIn).toBeNull();
    expect(after.reservations).toEqual([
      expect.objectContaining({ id: held.id, status: 'pending', holdExpired: true }),
    ]);
    await expect(client.reservation.get({ id: held.id })).resolves.toMatchObject({
      status: 'pending',
      holdExpired: true,
      nextChangeIn: null,
    });

    // The expired hold does not block a new booking of the same room.
    await expect(
      client.reservation.create({
        ...stayOf(place, 1, 3),
        roomId: place.rooms[0]?.id ?? null,
        confirm: true,
      }),
    ).resolves.toMatchObject({ status: 'confirmed' });
  });

  it('frees a room type held without a room at its deadline', async () => {
    const { org, client, place } = await setUp();
    await client.reservation.create(stayOf(place, 1, 3));

    await holdsEndIn(org, 20);
    expect((await freeOn(client, place)).available).toBe(0);
    await expect(
      client.reservation.create({ ...stayOf(place, 1, 3), confirm: true }),
    ).rejects.toMatchObject({ code: 'NO_AVAILABILITY' });

    await twentyMinutesPass(org);

    expect((await freeOn(client, place)).available).toBe(1);
    await expect(
      client.reservation.create({ ...stayOf(place, 1, 3), confirm: true }),
    ).resolves.toMatchObject({ status: 'confirmed' });
  });

  it('frees an inventory hold at its deadline on the calendar and the search', async () => {
    const { org, client, place } = await setUp();
    const { ratePlanId, ...dates } = stayOf(place, 1, 3);
    await client.inventoryHold.create({ ...dates, minutes: 20 });

    await holdsEndIn(org, 20);
    await expect(freeOn(client, place)).resolves.toEqual({ available: 0, minutesLeft: 20 });
    expect(minutesLeft((await gridOf(client, place)).nextChangeIn)).toBe(20);

    await twentyMinutesPass(org);

    await expect(freeOn(client, place)).resolves.toEqual({ available: 1, minutesLeft: null });
    const after = await gridOf(client, place);
    expect(after.holds).toEqual([]);
    expect(after.nextChangeIn).toBeNull();
  });

  it('frees all twenty rooms of a group hold and keeps the group', async () => {
    const { org, client, place } = await setUp(20);

    const { groupId } = await client.reservation.createGroup({
      ...stayOf(place, 1, 3),
      groupName: 'Choir',
      rooms: [
        {
          roomTypeId: place.roomType.id,
          ratePlanId: place.plan.id,
          quantity: 20,
          adults: 2,
          children: 0,
        },
      ],
      organizer: { firstName: 'Bat', phone: '99112233' },
      stage: 'hold',
      heldUntil: new Date(Date.now() + 60 * MINUTE).toISOString(),
    });

    await holdsEndIn(org, 20);
    expect((await freeOn(client, place)).available).toBe(0);
    expect(minutesLeft((await gridOf(client, place)).nextChangeIn)).toBe(20);

    await twentyMinutesPass(org);

    expect((await freeOn(client, place)).available).toBe(20);
    expect(await gridFree(client, place)).toBe(20);

    const { rooms } = await client.reservation.getGroup({
      propertyId: place.property.id,
      groupId,
    });

    expect(rooms).toHaveLength(20);
    expect(rooms.every((room) => room.status === 'pending' && room.holdExpired)).toBe(true);
    expect((await gridOf(client, place)).reservations).toHaveLength(20);
  });

  it('keeps the room of a reservation confirmed before the deadline', async () => {
    const { org, client, place } = await setUp();

    const held = await client.reservation.create({
      ...stayOf(place, 1, 3),
      roomId: place.rooms[0]?.id ?? null,
    });

    await holdsEndIn(org, 20);
    await client.reservation.confirm({ id: held.id });
    await twentyMinutesPass(org);

    expect((await freeOn(client, place)).available).toBe(0);
    expect(await gridFree(client, place)).toBe(0);
    expect((await gridOf(client, place)).reservations).toEqual([
      expect.objectContaining({ id: held.id, status: 'confirmed', holdExpired: false }),
    ]);
    await expect(
      client.reservation.create({ ...stayOf(place, 1, 3), confirm: true }),
    ).rejects.toMatchObject({ code: 'NO_AVAILABILITY' });
  });

  it('keeps a hold by the database clock when the app clock is ahead', async () => {
    const { org, client, place } = await setUp();
    const held = await client.reservation.create(stayOf(place, 1, 2));
    await client.reservation.create({ ...stayOf(place, 2, 3), confirm: true });

    await holdsEndIn(org, 20);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 30 * MINUTE });

    // The hold still keeps its room, so stretching it into the sold night is refused.
    await expect(
      client.reservation.modify({ id: held.id, checkOut: stayOf(place, 1, 3).checkOut }),
    ).rejects.toMatchObject({ code: 'NO_AVAILABILITY' });
  });
});
