import { describe, expect, it } from 'vite-plus/test';
import { batchHallSize } from '#/modules/restaurant/rules/floor.ts';
import { clientAs, hotel, newOrg, stayOf } from '#/test/helpers.ts';

/** A moment on 15 January 2030 at the test hotel, which keeps UTC. */
const at = (hour: number, minute = 0) => new Date(Date.UTC(2030, 0, 15, hour, minute));

const guest = { guestName: 'Bat', guestPhone: '99112233', partySize: 2 };

const floor = async () => {
  const client = clientAs(newOrg());
  const place = await hotel(client);
  const outlet = await client.outlet.create({ propertyId: place.property.id, name: 'Restaurant' });
  const [one, two] = await client.outlet.addTables({ outletId: outlet.id, names: ['1', '2'] });

  return {
    client,
    place,
    outlet,
    hallId: one?.hallId ?? '',
    one: one?.id ?? '',
    two: two?.id ?? '',
  };
};

describe('a booking kept after its outlet changes', () => {
  it('still takes the guest’s details once the hours no longer hold it, but not a move', async () => {
    const { client, outlet, hallId, one } = await floor();

    const booking = await client.tableBooking.create({
      hallId,
      tableIds: [one],
      startsAt: at(18),
      endsAt: at(20),
      ...guest,
    });

    await client.outlet.update({ id: outlet.id, closesAt: '19:00' });

    await expect(
      client.tableBooking.update({ id: booking.id, guestName: 'Dorj', note: 'Window' }),
    ).resolves.toMatchObject({ guestName: 'Dorj', note: 'Window', startsAt: at(18) });
    // The same place and time sent back is no move.
    await expect(
      client.tableBooking.update({
        id: booking.id,
        hallId,
        tableIds: [one],
        wholeHall: false,
        startsAt: at(18),
        endsAt: at(20),
        partySize: 3,
      }),
    ).resolves.toMatchObject({ partySize: 3, endsAt: at(20) });
    await expect(
      client.tableBooking.update({ id: booking.id, endsAt: at(19, 30) }),
    ).rejects.toMatchObject({ code: 'SERVICE_CLOSED', data: { closesAt: '19:00' } });
    await expect(
      client.tableBooking.update({ id: booking.id, startsAt: at(17, 30) }),
    ).rejects.toMatchObject({ code: 'SERVICE_CLOSED' });
    await expect(client.tableBooking.get({ id: booking.id })).resolves.toMatchObject({
      guestName: 'Dorj',
      partySize: 3,
      startsAt: at(18),
      endsAt: at(20),
    });
  });

  it('checks a stay named on a guest-only change', async () => {
    const { client, outlet, hallId, one } = await floor();
    const elsewhere = await hotel(client);
    const away = await client.reservation.create({ ...stayOf(elsewhere, 5, 6), hold: false });

    const booking = await client.tableBooking.create({
      hallId,
      tableIds: [one],
      startsAt: at(18),
      endsAt: at(20),
      ...guest,
    });

    await expect(
      client.tableBooking.update({ id: booking.id, reservationId: away.id }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY', data: { field: 'reservationId' } });
    await expect(
      client.tableBooking.update({ id: booking.id, reservationId: 'nobody' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'reservation' } });
    await expect(client.tableBooking.get({ id: booking.id })).resolves.toMatchObject({
      reservationId: null,
      outletId: outlet.id,
    });
  });
});

describe('turning an outlet off', () => {
  it('waits for its bookings still to come and its open checks', async () => {
    const { client, place, outlet, hallId, one } = await floor();
    const other = await client.outlet.create({ propertyId: place.property.id, name: 'Bar' });
    const [bar] = await client.outlet.addTables({ outletId: other.id, names: ['B1'] });

    // A booking at another outlet, or one over already, holds nothing here.
    await client.tableBooking.create({
      hallId: bar?.hallId ?? '',
      tableIds: [bar?.id ?? ''],
      startsAt: at(18),
      endsAt: at(20),
      ...guest,
    });
    await client.tableBooking.create({
      hallId,
      tableIds: [one],
      startsAt: new Date(Date.UTC(2020, 0, 15, 12)),
      endsAt: new Date(Date.UTC(2020, 0, 15, 14)),
      ...guest,
      guestName: 'Past',
    });

    const coming = await client.tableBooking.create({
      hallId,
      tableIds: [one],
      startsAt: at(18),
      endsAt: at(20),
      ...guest,
      guestName: 'Saraa',
    });

    await expect(client.outlet.update({ id: outlet.id, active: false })).rejects.toMatchObject({
      code: 'TABLE_TAKEN',
      message: 'A booking for Saraa holds them',
      data: { tables: 'Saraa' },
    });
    await client.tableBooking.setStatus({ id: coming.id, status: 'cancelled' });

    const check = await client.check.open({ outletId: outlet.id, covers: 2 });

    await expect(client.outlet.update({ id: outlet.id, active: false })).rejects.toMatchObject({
      code: 'TABLE_IN_USE',
      message: `Check ${check.number} is still open`,
      data: { check: check.number },
    });
    // Renaming it while busy is fine; only turning it off waits.
    await expect(
      client.outlet.update({ id: outlet.id, name: 'Dining', active: true }),
    ).resolves.toMatchObject({ name: 'Dining', active: true });
    await client.check.void({ id: check.id, reason: 'Opened by mistake' });

    await expect(client.outlet.update({ id: outlet.id, active: false })).resolves.toMatchObject({
      active: false,
    });
    await expect(
      client.tableBooking.create({
        hallId,
        tableIds: [one],
        startsAt: at(12),
        endsAt: at(13),
        ...guest,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'outlet' } });
  });
});

describe('taking a hall off the floor', () => {
  it('never leaves a booking on a removed hall, however the two meet', async () => {
    for (const hour of [12, 14, 16]) {
      const { client, hallId, one } = await floor();

      const [removed, booked] = await Promise.allSettled([
        client.outlet.removeHall({ id: hallId }),
        client.tableBooking.create({
          hallId,
          tableIds: [one],
          startsAt: at(hour),
          endsAt: at(hour + 1),
          ...guest,
        }),
      ]);

      expect([removed.status, booked.status]).not.toEqual(['fulfilled', 'fulfilled']);

      const refusal: unknown =
        removed.status === 'rejected'
          ? removed.reason
          : booked.status === 'rejected'
            ? booked.reason
            : null;

      expect(refusal).toMatchObject({
        code: removed.status === 'rejected' ? 'TABLE_TAKEN' : 'NOT_FOUND',
      });
    }
  });
});

/** Table names T1, T2, … up to `count`. */
const names = (count: number) => Array.from({ length: count }, (_, index) => `T${index + 1}`);

describe('a hall made for a batch of tables', () => {
  it('sizes a new hall for the tables, in rows of six', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);

    const sizeFor = async (count: number) => {
      const outlet = await client.outlet.create({
        propertyId: place.property.id,
        name: `Hall of ${count}`,
      });

      const tables = await client.outlet.addTables({ outletId: outlet.id, names: names(count) });
      const hall = await client.outlet.hall({ id: tables[0]?.hallId ?? '' });

      return { count: tables.length, width: hall.width, depth: hall.depth };
    };

    await expect(sizeFor(1)).resolves.toEqual({ count: 1, width: 8, depth: 8 });
    await expect(sizeFor(7)).resolves.toEqual({ count: 7, width: 38, depth: 14 });
  });

  it('takes longer rows once rows of six would run past the plan', () => {
    // Thirty-three rows of six fill the plan's depth; past that a row takes seven.
    expect(batchHallSize(198)).toEqual({ width: 38, depth: 200 });
    expect(batchHallSize(199)).toEqual({ width: 44, depth: 176 });
    expect(batchHallSize(200)).toEqual({ width: 44, depth: 176 });
  });
});
