import { describe, expect, it } from 'vite-plus/test';
import { manifest } from '#/core.ts';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';

/** A moment on 15 January 2030 at the test hotel, which keeps UTC. */
const at = (hour: number, minute = 0) => new Date(Date.UTC(2030, 0, 15, hour, minute));

const guest = { guestName: 'Bat', guestPhone: '99112233', partySize: 2 };

const floor = async (org = newOrg()) => {
  const client = clientAs(org);
  const place = await hotel(client);
  const outlet = await client.outlet.create({ propertyId: place.property.id, name: 'Restaurant' });
  const [one, two] = await client.outlet.addTables({ outletId: outlet.id, names: ['1', '2'] });
  const hallId = one?.hallId ?? '';

  return { client, place, outlet, hallId, one: one?.id ?? '', two: two?.id ?? '' };
};

describe('table bookings', () => {
  it('books tables once at a time, within the outlet’s hours', async () => {
    const { client, outlet, hallId, one, two } = await floor();
    const evening = { hallId, startsAt: at(18), endsAt: at(20), ...guest };

    const booked = await client.tableBooking.create({ ...evening, tableIds: [one] });

    expect(booked).toMatchObject({ status: 'booked', source: 'staff', tableNames: ['1'] });
    await expect(
      client.tableBooking.create({
        ...evening,
        tableIds: [one, two],
        startsAt: at(19),
        endsAt: at(21),
      }),
    ).rejects.toMatchObject({ code: 'TABLE_TAKEN', data: { tables: '1' } });
    await expect(
      client.tableBooking.create({ ...evening, tableIds: [one], startsAt: at(20), endsAt: at(22) }),
    ).resolves.toMatchObject({ status: 'booked' });
    await expect(
      client.tableBooking.create({ ...evening, tableIds: [two], startsAt: at(21), endsAt: at(23) }),
    ).rejects.toMatchObject({ code: 'SERVICE_CLOSED', data: { closesAt: '22:00' } });
    await expect(client.tableBooking.create({ ...evening, wholeHall: true })).rejects.toMatchObject(
      { code: 'WRONG_PLACE' },
    );
    await expect(
      client.tableBooking.create({ ...evening, tableIds: [two], endsAt: at(18) }),
    ).rejects.toMatchObject({ code: 'ENDS_BEFORE_START' });

    const free = await client.tableBooking.free({
      outletId: outlet.id,
      startsAt: at(19),
      partySize: 6,
    });

    expect(free).toMatchObject({ endsAt: at(21), withinHours: true });
    expect(free.tables.map(({ name, free: open, fits }) => ({ name, open, fits }))).toEqual([
      { name: '1', open: false, fits: false },
      { name: '2', open: true, fits: false },
    ]);

    const day = await client.tableBooking.list({
      propertyId: outlet.propertyId,
      outletId: outlet.id,
      from: at(0),
      to: at(23),
    });

    expect(day.map((booking) => booking.startsAt)).toEqual([at(18), at(20)]);
  });

  it('moves a booking, then seats the party at its table with a check', async () => {
    const { client, hallId, one, two } = await floor();
    const lunch = { hallId, startsAt: at(12), endsAt: at(14), ...guest };
    const first = await client.tableBooking.create({ ...lunch, tableIds: [one] });
    const other = await client.tableBooking.create({ ...lunch, tableIds: [two] });

    await expect(
      client.tableBooking.update({ id: other.id, tableIds: [one] }),
    ).rejects.toMatchObject({ code: 'TABLE_TAKEN' });
    await expect(
      client.tableBooking.update({ id: other.id, startsAt: at(14), endsAt: at(15), partySize: 4 }),
    ).resolves.toMatchObject({ startsAt: at(14), partySize: 4, tableNames: ['2'] });

    const seated = await client.tableBooking.setStatus({ id: first.id, status: 'seated' });

    expect(seated.status).toBe('seated');
    expect(seated.seatedAt).toBeInstanceOf(Date);
    await expect(client.check.get({ id: seated.checkId ?? '' })).resolves.toMatchObject({
      status: 'open',
      tableName: '1',
      covers: 2,
    });
    await expect(
      client.tableBooking.setStatus({ id: first.id, status: 'cancelled' }),
    ).rejects.toMatchObject({ code: 'WRONG_STATUS', data: { status: 'seated' } });
    await expect(
      client.tableBooking.setStatus({ id: other.id, status: 'no_show' }),
    ).resolves.toMatchObject({ status: 'no_show' });

    // A no-show lets go of its table.
    await expect(
      client.tableBooking.create({ ...lunch, tableIds: [two], startsAt: at(14), endsAt: at(15) }),
    ).resolves.toMatchObject({ status: 'booked' });
  });

  it('checks a booking again for any change to its place, and none to its guest', async () => {
    const { client, outlet, hallId, one, two } = await floor();
    const terrace = await client.outlet.addHall({ outletId: outlet.id, name: 'Terrace' });

    const outside = await client.outlet.addTables({
      outletId: outlet.id,
      hallId: terrace.id,
      names: ['3'],
    });

    const three = outside.find((table) => table.name === '3')?.id ?? '';
    const lunch = { hallId, startsAt: at(12), endsAt: at(14), ...guest };
    const booking = await client.tableBooking.create({ ...lunch, tableIds: [one, two] });

    await expect(
      client.tableBooking.update({ id: booking.id, hallId: terrace.id }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'A table is not in Terrace',
      data: { record: 'outlet_table' },
    });
    await expect(
      client.tableBooking.update({ id: booking.id, wholeHall: true, tableIds: [one, two] }),
    ).rejects.toMatchObject({ code: 'WRONG_PLACE' });
    await expect(
      client.tableBooking.update({ id: booking.id, tableIds: [one, three] }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'outlet_table' } });

    await client.outlet.update({ id: outlet.id, opensAt: '13:00', closesAt: '22:00' });

    await expect(
      client.tableBooking.update({ id: booking.id, tableIds: [one] }),
    ).rejects.toMatchObject({ code: 'SERVICE_CLOSED', data: { opensAt: '13:00' } });
    await expect(
      client.tableBooking.update({ id: booking.id, guestName: 'Dorj' }),
    ).resolves.toMatchObject({
      guestName: 'Dorj',
      hallId,
      tableNames: ['1', '2'],
      wholeHall: false,
    });
    await expect(
      client.tableBooking.update({ id: 'no-such-booking', guestName: 'Dorj' }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'No such table booking',
      data: { record: 'table_booking' },
    });
  });

  it('keeps a hall that a booking still to come holds', async () => {
    const { client, hallId, one } = await floor();

    await client.tableBooking.create({
      hallId,
      tableIds: [one],
      startsAt: at(18),
      endsAt: at(20),
      ...guest,
    });

    await expect(client.outlet.removeHall({ id: hallId })).rejects.toMatchObject({
      code: 'TABLE_TAKEN',
    });
  });

  it('shows the front desk the day’s bookings at every outlet', async () => {
    const org = newOrg();
    const { client, place, hallId, one } = await floor(org);
    const bar = await client.outlet.create({ propertyId: place.property.id, name: 'Bar' });
    const [counter] = await client.outlet.addTables({ outletId: bar.id, names: ['B1'] });

    await client.tableBooking.create({
      hallId,
      tableIds: [one],
      startsAt: at(18),
      endsAt: at(20),
      ...guest,
    });
    await client.tableBooking.create({
      hallId: counter?.hallId ?? '',
      tableIds: [counter?.id ?? ''],
      startsAt: at(12),
      endsAt: at(13),
      ...guest,
      guestName: 'Dorj',
    });

    const frontDesk =
      manifest.permissionSets.find((set) => set.key === 'front_desk')?.permissions ?? [];

    const day = await clientAs(org, frontDesk).tableBooking.list({
      propertyId: place.property.id,
      from: at(0),
      to: at(24),
    });

    expect(day.map((booking) => [booking.guestName, booking.outletName])).toEqual([
      ['Dorj', 'Bar'],
      ['Bat', 'Restaurant'],
    ]);
  });
});
