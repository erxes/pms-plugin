import { describe, expect, it } from 'vite-plus/test';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';

const at = (hour: number) => new Date(Date.UTC(2030, 0, 15, hour));

const guest = { guestName: 'Bat', guestPhone: '99112233', partySize: 2 };

/** An outlet with a main hall of tables 1 and 2, four seats each, and a terrace of one of six. */
const floor = async () => {
  const client = clientAs(newOrg());
  const place = await hotel(client);
  const outlet = await client.outlet.create({ propertyId: place.property.id, name: 'Restaurant' });
  const main = await client.outlet.addTables({ outletId: outlet.id, names: ['1', '2'] });
  const terrace = await client.outlet.addHall({ outletId: outlet.id, name: 'Terrace' });

  const all = await client.outlet.addTables({
    outletId: outlet.id,
    hallId: terrace.id,
    names: ['T1'],
    seats: 6,
  });

  const idOf = (name: string) => all.find((table) => table.name === name)?.id ?? '';

  return {
    client,
    place,
    outlet,
    hallId: main[0]?.hallId ?? '',
    terrace: terrace.id,
    one: idOf('1'),
    two: idOf('2'),
    six: idOf('T1'),
  };
};

const filter = (path: string, op: string, value: unknown) =>
  JSON.stringify({ match: 'all', rules: [{ path, op, value }] });

/** A refused input, naming the field and why. */
const refused = (field: string, message: string) => ({
  status: 400,
  data: { issues: [{ message, path: [field] }] },
});

describe('what is free to book', () => {
  it('gives each table and hall in use, whether it is free and seats the party', async () => {
    const { client, outlet, hallId, terrace, one } = await floor();
    const gone = await client.outlet.addHall({ outletId: outlet.id, name: 'Old' });

    await client.outlet.addTables({ outletId: outlet.id, hallId: gone.id, names: ['O1'] });
    await client.outlet.removeHall({ id: gone.id });

    const booking = await client.tableBooking.create({
      ...guest,
      hallId,
      tableIds: [one],
      startsAt: at(18),
      endsAt: at(20),
    });

    const ask = (partySize: number, except?: string) =>
      client.tableBooking.free({ outletId: outlet.id, startsAt: at(19), partySize, except });

    const six = await ask(6);

    expect(six.tables.map(({ name, free, fits }) => ({ name, free, fits }))).toEqual([
      { name: '1', free: false, fits: false },
      { name: '2', free: true, fits: false },
      { name: 'T1', free: true, fits: true },
    ]);
    expect(six.halls.map(({ name, seats, free, fits }) => ({ name, seats, free, fits }))).toEqual([
      { name: 'Restaurant', seats: 8, free: false, fits: true },
      { name: 'Terrace', seats: 6, free: true, fits: true },
    ]);

    const nine = await ask(9);

    expect(nine.halls.map(({ fits }) => fits)).toEqual([false, false]);
    await expect(ask(8)).resolves.toMatchObject({
      halls: [{ fits: true }, { fits: false }],
    });
    await expect(ask(7, booking.id)).resolves.toMatchObject({
      tables: [{ free: true }, { free: true }, { free: true, fits: false }],
      halls: [{ free: true }, { free: true }],
    });

    await client.outlet.updateHall({ id: terrace, bookable: true });
    await client.tableBooking.create({
      ...guest,
      hallId: terrace,
      wholeHall: true,
      startsAt: at(19),
      endsAt: at(21),
    });
    await expect(ask(2)).resolves.toMatchObject({
      tables: [{ free: false }, { free: true }, { free: false }],
      halls: [{ free: false }, { free: false, bookable: true }],
    });
  });
});

describe('an outlet’s halls and outlets listed', () => {
  it('orders halls as added, and narrows them by name and filter', async () => {
    const { client, outlet } = await floor();

    const halls = await client.outlet.halls({ propertyId: outlet.propertyId, outletId: outlet.id });

    expect(halls.map(({ name, sort }) => ({ name, sort }))).toEqual([
      { name: 'Restaurant', sort: 0 },
      { name: 'Terrace', sort: 1 },
    ]);
    await expect(
      client.outlet.halls({ propertyId: outlet.propertyId, outletId: outlet.id, search: 'terr' }),
    ).resolves.toEqual([expect.objectContaining({ name: 'Terrace' })]);
    await expect(
      client.outlet.halls({
        propertyId: outlet.propertyId,
        outletId: outlet.id,
        filter: filter('subject.name', 'eq', 'Restaurant'),
      }),
    ).resolves.toEqual([expect.objectContaining({ name: 'Restaurant' })]);
  });

  it('lists outlets by name, in use or not, and narrows them', async () => {
    const { client, place } = await floor();
    const bar = await client.outlet.create({ propertyId: place.property.id, name: 'Bar' });

    await client.outlet.update({ id: bar.id, active: false });

    const names = async (input: Omit<Parameters<typeof client.outlet.list>[0], 'propertyId'>) =>
      (await client.outlet.list({ ...input, propertyId: place.property.id })).map(
        (outlet) => outlet.name,
      );

    await expect(names({})).resolves.toEqual(['Bar', 'Restaurant']);
    await expect(names({ active: true })).resolves.toEqual(['Restaurant']);
    await expect(names({ active: false })).resolves.toEqual(['Bar']);
    await expect(names({ search: 'rest' })).resolves.toEqual(['Restaurant']);
    await expect(names({ filter: filter('subject.name', 'eq', 'Bar') })).resolves.toEqual(['Bar']);
  });

  it('names what it cannot find', async () => {
    const { client, outlet } = await floor();

    const other = await client.outlet.create({
      propertyId: outlet.propertyId,
      name: 'Bar',
    });

    const noHall = {
      code: 'NOT_FOUND',
      message: 'No such outlet hall',
      data: { record: 'outlet_hall' },
    };

    await expect(client.outlet.get({ id: 'nobody' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'No such outlet',
      data: { record: 'outlet' },
    });
    await expect(client.outlet.update({ id: 'nobody', name: 'X' })).rejects.toMatchObject({
      data: { record: 'outlet' },
    });
    await expect(client.outlet.hall({ id: 'nobody' })).rejects.toMatchObject(noHall);
    await expect(client.outlet.updateHall({ id: 'nobody', name: 'X' })).rejects.toMatchObject(
      noHall,
    );
    await expect(client.outlet.removeHall({ id: 'nobody' })).rejects.toMatchObject(noHall);

    const [hall] = await client.outlet.halls({
      propertyId: outlet.propertyId,
      outletId: outlet.id,
    });

    await expect(
      client.outlet.addTables({ outletId: other.id, hallId: hall?.id ?? '', names: ['9'] }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'No such hall at this outlet',
      data: { record: 'outlet_hall' },
    });
  });
});

describe('a hall’s floor plan', () => {
  it('names what is wrong with the room’s outline', async () => {
    const { client, outlet } = await floor();

    const draw = (outline: { x: number; y: number }[]) =>
      client.outlet.addHall({ outletId: outlet.id, name: 'Room', outline });

    await expect(
      draw([
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ]),
    ).rejects.toMatchObject(refused('outline', 'A room needs at least 3 corners'));
    await expect(
      draw([
        { x: 0, y: 0 },
        { x: 41, y: 0 },
        { x: 41, y: 24 },
      ]),
    ).rejects.toMatchObject(
      refused('outline', 'The corner at 41, 0 is outside the 40 × 24 floor plan'),
    );
    await expect(
      draw([
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 0 },
        { x: 0, y: 10 },
      ]),
    ).rejects.toMatchObject(refused('outline', 'Two corners are at 10, 0'));
    await expect(
      draw([
        { x: 0, y: 0 },
        { x: 10, y: 10 },
        { x: 10, y: 0 },
        { x: 0, y: 10 },
      ]),
    ).rejects.toMatchObject(refused('outline', 'The room’s walls cross'));
    await expect(
      draw([
        { x: 0, y: 0 },
        { x: 40, y: 0 },
        { x: 40, y: 24 },
      ]),
    ).resolves.toMatchObject({
      outline: [
        { x: 0, y: 0 },
        { x: 40, y: 0 },
        { x: 40, y: 24 },
      ],
    });
  });

  it('keeps fixtures on the plan, each by its own id', async () => {
    const { client, terrace } = await floor();
    const plan = await client.outlet.hall({ id: terrace });

    const bar = {
      id: 'bar',
      kind: 'bar',
      x: 30,
      y: 20,
      width: 10,
      height: 4,
      rotation: 0,
      label: '',
      tone: 'warning',
    } as const;

    await expect(
      client.outlet.saveHall({ ...plan, fixtures: [bar, { ...bar, x: 0 }] }),
    ).rejects.toMatchObject(refused('fixtures', 'Two fixtures share an id'));
    await expect(
      client.outlet.saveHall({ ...plan, fixtures: [{ ...bar, width: 11 }] }),
    ).rejects.toMatchObject(refused('fixtures', 'A bar is off the 40 × 24 floor plan'));
    await expect(
      client.outlet.saveHall({ ...plan, fixtures: [{ ...bar, height: 5 }] }),
    ).rejects.toMatchObject(refused('fixtures', 'A bar is off the 40 × 24 floor plan'));
    await expect(client.outlet.saveHall({ ...plan, fixtures: [bar] })).resolves.toMatchObject({
      fixtures: [{ id: 'bar', x: 30, width: 10 }],
    });
  });

  it('saves only its own tables, and keeps the ones a booking holds', async () => {
    const { client, hallId, terrace, one, six } = await floor();
    const plan = await client.outlet.hall({ id: terrace });
    const main = await client.outlet.hall({ id: hallId });
    const [stranger] = main.tables;

    await expect(
      client.outlet.saveHall({ ...plan, tables: [...plan.tables, ...main.tables.slice(0, 1)] }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: `${stranger?.name ?? ''} is not a table of this hall`,
      data: { record: 'outlet_table' },
    });
    await expect(
      client.outlet.saveHall({
        ...plan,
        tables: plan.tables.map((table) => ({ ...table, name: '1' })),
      }),
    ).rejects.toMatchObject({
      code: 'TAKEN',
      message: 'The outlet has a table by that name',
      data: { field: 'name' },
    });

    const booking = await client.tableBooking.create({
      ...guest,
      hallId: terrace,
      tableIds: [six],
      startsAt: at(18),
      endsAt: at(20),
    });

    const held = {
      code: 'TABLE_TAKEN',
      message: 'A booking for Bat holds them',
      data: { tables: 'Bat' },
    };

    // Saved as it is, the hall keeps the table the booking holds.
    const kept = await client.outlet.saveHall(plan);

    expect(kept.tables.map((table) => table.id)).toEqual([six]);
    await expect(client.outlet.saveHall({ ...kept, tables: [] })).rejects.toMatchObject(held);
    // A table the booking does not hold goes.
    await expect(
      client.outlet.saveHall({ ...main, tables: main.tables.filter((table) => table.id === one) }),
    ).resolves.toMatchObject({ tables: [{ id: one }] });

    await client.tableBooking.setStatus({ id: booking.id, status: 'seated' });
    await expect(client.outlet.removeHall({ id: terrace })).rejects.toMatchObject(held);
  });
});
