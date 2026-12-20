import { describe, expect, it } from 'vite-plus/test';
import { clientAs, hotel, newOrg, stayOf } from '#/test/helpers.ts';

const at = (hour: number, minute = 0, day = 15) => new Date(Date.UTC(2030, 0, day, hour, minute));

const guest = { guestName: 'Bat', guestPhone: '99112233', partySize: 2 };

/** An outlet with a main hall of tables 1 and 2, and a terrace of one six-seat table. */
const floor = async () => {
  const client = clientAs(newOrg());
  const place = await hotel(client);
  const outlet = await client.outlet.create({ propertyId: place.property.id, name: 'Restaurant' });
  const [one, two] = await client.outlet.addTables({ outletId: outlet.id, names: ['1', '2'] });
  const terrace = await client.outlet.addHall({ outletId: outlet.id, name: 'Terrace' });
  // Adding tables gives every table of the outlet back.

  const all = await client.outlet.addTables({
    outletId: outlet.id,
    hallId: terrace.id,
    names: ['T1'],
    seats: 6,
  });

  const six = all.find((table) => table.name === 'T1');

  return {
    client,
    place,
    outlet,
    hallId: one?.hallId ?? '',
    one: one?.id ?? '',
    two: two?.id ?? '',
    terrace: terrace.id,
    six: six?.id ?? '',
  };
};

describe('when a table booking may be made', () => {
  it('holds a booking to the outlet’s hours, overnight and round the clock too', async () => {
    const { client, outlet, hallId, one } = await floor();

    const book = (startsAt: Date, endsAt: Date) =>
      client.tableBooking.create({ ...guest, hallId, tableIds: [one], startsAt, endsAt });

    // Twelve hours is the longest booking, and 10:00 to 22:00 just holds it.
    await expect(book(at(10), at(22))).resolves.toMatchObject({ status: 'booked' });
    await expect(book(at(10), at(22, 1))).rejects.toMatchObject({
      code: 'TOO_LONG',
      message: 'A booking lasts at most 720 minutes',
      data: { max: 720 },
    });

    await client.outlet.update({ id: outlet.id, opensAt: '10:30', closesAt: '18:00' });
    await expect(book(at(10, 15, 16), at(11, 0, 16))).rejects.toMatchObject({
      code: 'SERVICE_CLOSED',
      message: 'The outlet is open 10:30 to 18:00',
      data: { opensAt: '10:30', closesAt: '18:00' },
    });
    await expect(book(at(10, 30, 16), at(11, 0, 16))).resolves.toMatchObject({ status: 'booked' });

    await client.outlet.update({ id: outlet.id, opensAt: '18:00', closesAt: '02:00' });
    await expect(book(at(23, 0, 17), at(1, 0, 18))).resolves.toMatchObject({ status: 'booked' });
    await expect(book(at(1, 0, 18), at(2, 0, 18))).resolves.toMatchObject({ status: 'booked' });
    await expect(book(at(1, 30, 19), at(2, 30, 19))).rejects.toMatchObject({
      code: 'SERVICE_CLOSED',
    });
    await expect(book(at(17, 0, 19), at(18, 0, 19))).rejects.toMatchObject({
      code: 'SERVICE_CLOSED',
    });
    await expect(book(at(18, 0, 19), at(19, 0, 19))).resolves.toMatchObject({ status: 'booked' });

    await client.outlet.update({ id: outlet.id, opensAt: '09:00', closesAt: '09:00' });
    await expect(book(at(23, 0, 20), at(9, 0, 21))).resolves.toMatchObject({ status: 'booked' });
  });

  it('books tables of the hall, or the whole of a hall guests book whole', async () => {
    const { client, place, hallId, one, two, terrace, six } = await floor();
    const evening = { ...guest, startsAt: at(18), endsAt: at(20) };

    const wrongPlace = {
      code: 'WRONG_PLACE',
      message: 'Book tables, or the whole of a hall guests book whole',
    };

    await expect(client.tableBooking.create({ ...evening, hallId })).rejects.toMatchObject(
      wrongPlace,
    );
    await expect(
      client.tableBooking.create({ ...evening, hallId: 'nobody', tableIds: [one] }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'No such outlet hall',
      data: { record: 'outlet_hall' },
    });
    await expect(
      client.tableBooking.create({ ...evening, hallId, tableIds: [one, six] }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'A table is not in Restaurant',
      data: { record: 'outlet_table' },
    });

    await client.outlet.updateHall({ id: terrace, bookable: true });
    await expect(
      client.tableBooking.create({ ...evening, hallId: terrace, tableIds: [six], wholeHall: true }),
    ).rejects.toMatchObject(wrongPlace);

    const whole = await client.tableBooking.create({
      ...evening,
      hallId: terrace,
      wholeHall: true,
    });

    expect(whole).toMatchObject({ wholeHall: true, tableIds: [], hallName: 'Terrace' });
    await expect(
      client.tableBooking.create({ ...evening, hallId: terrace, tableIds: [six] }),
    ).rejects.toMatchObject({
      code: 'TABLE_TAKEN',
      message: 'Terrace is booked then',
      data: { tables: 'Terrace' },
    });

    await client.tableBooking.create({ ...evening, hallId, tableIds: [one, two] });
    await expect(
      client.tableBooking.create({ ...evening, hallId, tableIds: [two] }),
    ).rejects.toMatchObject({
      code: 'TABLE_TAKEN',
      message: '1, 2 is booked then',
      data: { tables: '1, 2' },
    });

    const elsewhere = await client.reservation.create({
      ...stayOf(await hotel(client), 5, 6),
      hold: false,
    });

    const here = await client.reservation.create({ ...stayOf(place, 5, 6), hold: false });
    const later = { ...guest, hallId, tableIds: [one], startsAt: at(12), endsAt: at(13) };

    await expect(
      client.tableBooking.create({ ...later, reservationId: elsewhere.id }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY', data: { field: 'reservationId' } });
    await expect(
      client.tableBooking.create({ ...later, reservationId: 'nobody' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'reservation' } });
    await expect(
      client.tableBooking.create({ ...later, reservationId: here.id }),
    ).resolves.toMatchObject({ reservationId: here.id });
  });

  it('moves a booking between a whole hall and its tables, and checks a stay named on the way', async () => {
    const { client, terrace, six } = await floor();

    await client.outlet.updateHall({ id: terrace, bookable: true });

    const whole = await client.tableBooking.create({
      ...guest,
      hallId: terrace,
      wholeHall: true,
      startsAt: at(18),
      endsAt: at(20),
    });

    await expect(
      client.tableBooking.update({ id: whole.id, startsAt: at(19), endsAt: at(21) }),
    ).resolves.toMatchObject({ wholeHall: true, tableIds: [] });
    await expect(
      client.tableBooking.update({ id: whole.id, tableIds: [six] }),
    ).resolves.toMatchObject({ wholeHall: false, tableNames: ['T1'] });
    await expect(
      client.tableBooking.update({ id: whole.id, startsAt: at(12), reservationId: 'nobody' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'reservation' } });
    await expect(client.tableBooking.get({ id: whole.id })).resolves.toMatchObject({
      startsAt: at(19),
      reservationId: null,
    });
  });
});

describe('a table booking’s steps', () => {
  it('stamps each step, and changes no booking that is over', async () => {
    const { client, hallId, one, two } = await floor();

    const book = (tableId: string, hour: number) =>
      client.tableBooking.create({
        ...guest,
        hallId,
        tableIds: [tableId],
        startsAt: at(hour),
        endsAt: at(hour + 1),
      });

    const kept = await book(one, 12);
    const dropped = await book(two, 12);

    await expect(
      client.tableBooking.update({ id: kept.id, note: 'Window' }),
    ).resolves.toMatchObject({ note: 'Window' });

    const cancelled = await client.tableBooking.setStatus({ id: dropped.id, status: 'cancelled' });

    expect(cancelled).toMatchObject({ status: 'cancelled', checkId: null, completedAt: null });
    expect(cancelled.cancelledAt).toBeInstanceOf(Date);
    await expect(
      client.tableBooking.update({ id: dropped.id, note: 'Late' }),
    ).rejects.toMatchObject({
      code: 'WRONG_STATUS',
      message: 'The booking is cancelled',
      data: { status: 'cancelled' },
    });

    const missed = await client.tableBooking.setStatus({
      id: (await book(two, 15)).id,
      status: 'no_show',
    });

    expect(missed).toMatchObject({ status: 'no_show', checkId: null });

    await client.tableBooking.setStatus({ id: kept.id, status: 'seated' });

    const completed = await client.tableBooking.setStatus({ id: kept.id, status: 'completed' });

    expect(completed).toMatchObject({ status: 'completed', cancelledAt: null });
    expect(completed.completedAt).toBeInstanceOf(Date);
    await expect(client.tableBooking.update({ id: kept.id, note: 'Late' })).rejects.toMatchObject({
      code: 'WRONG_STATUS',
      data: { status: 'completed' },
    });
  });

  it('lists a week of bookings at most', async () => {
    const { client, outlet } = await floor();
    const week = 7 * 24 * 3_600_000;

    await expect(
      client.tableBooking.list({
        propertyId: outlet.propertyId,
        outletId: outlet.id,
        from: at(0),
        to: new Date(at(0).getTime() + week),
      }),
    ).resolves.toEqual([]);
    await expect(
      client.tableBooking.list({
        propertyId: outlet.propertyId,
        outletId: outlet.id,
        from: at(0),
        to: new Date(at(0).getTime() + week + 1),
      }),
    ).rejects.toMatchObject({
      status: 400,
      data: { issues: [{ message: 'Ask for a week at most' }] },
    });
  });
});
