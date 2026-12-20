import { describe, expect, it } from 'vite-plus/test';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';

const floor = async () => {
  const client = clientAs(newOrg());
  const place = await hotel(client);
  const outlet = await client.outlet.create({ propertyId: place.property.id, name: 'Restaurant' });

  return { client, outlet };
};

const placeOf = ({ name, x, y, width, height }: { name: string } & Record<string, unknown>) => ({
  name,
  x,
  y,
  width,
  height,
});

describe('an outlet’s halls', () => {
  it('lays a batch of tables out as squares in a hall named after the outlet and sized for them', async () => {
    const { client, outlet } = await floor();

    const all = await client.outlet.addTables({
      outletId: outlet.id,
      names: ['1', '2', '2', '3', '4', '5', '6', '7'],
      seats: 2,
    });

    expect(all.map(placeOf).slice(0, 2)).toEqual([
      { name: '1', x: 2, y: 2, width: 4, height: 4 },
      { name: '2', x: 8, y: 2, width: 4, height: 4 },
    ]);
    expect(all.at(-1)).toMatchObject({ name: '7', x: 2, y: 8, seats: 2 });

    const [hall] = await client.outlet.halls({
      propertyId: outlet.propertyId,
      outletId: outlet.id,
    });

    expect(hall).toMatchObject({ name: 'Restaurant', width: 38, depth: 14, tables: 7, seats: 14 });
    await expect(
      client.outlet.addTables({ outletId: outlet.id, names: ['1'] }),
    ).rejects.toMatchObject({ code: 'TAKEN', data: { field: 'name' } });
    await expect(
      client.outlet.addTables({ outletId: outlet.id, names: ['8', '9', '10', '11', '12', '13'] }),
    ).rejects.toMatchObject({ code: 'NO_ROOM', data: { count: 1 } });
  });

  it('saves a floor plan whole: moves, renames, adds and removes tables', async () => {
    const { client, outlet } = await floor();
    const hall = await client.outlet.addHall({ outletId: outlet.id, name: 'Terrace' });

    const [one, two] = await client.outlet.addTables({
      outletId: outlet.id,
      hallId: hall.id,
      names: ['A', 'B'],
    });

    const plan = await client.outlet.hall({ id: hall.id });
    const square = { kind: 'square', seats: 4, width: 4, height: 4, rotation: 0 } as const;

    const saved = await client.outlet.saveHall({
      ...plan,
      name: 'Garden',
      fixtures: [
        {
          id: 'bar',
          kind: 'bar',
          x: 0,
          y: 20,
          width: 12,
          height: 3,
          rotation: 0,
          label: '',
          tone: 'warning',
        },
      ],
      tables: [
        { ...square, id: one?.id, name: 'B', x: 10, y: 10, rotation: 45 },
        { ...square, id: two?.id, name: 'A', x: 20, y: 10 },
        { ...square, name: 'C', kind: 'round', x: 30, y: 10 },
      ],
    });

    expect(saved).toMatchObject({ name: 'Garden', version: plan.version + 1 });
    expect(saved.tables.map((table) => table.name)).toEqual(['B', 'A', 'C']);
    expect(saved.tables.slice(0, 2).map((table) => table.id)).toEqual([one?.id, two?.id]);

    // An old tab's save would drop the tables added since.
    await expect(client.outlet.saveHall({ ...plan, tables: [] })).rejects.toMatchObject({
      code: 'PLAN_CHANGED',
    });

    const fresh = { ...saved, tables: saved.tables.slice(1) };

    await expect(
      client.outlet.saveHall({
        ...fresh,
        outline: [
          { x: 0, y: 0 },
          { x: 40, y: 24 },
          { x: 40, y: 0 },
          { x: 0, y: 24 },
        ],
      }),
    ).rejects.toMatchObject({ status: 400 });

    const trimmed = await client.outlet.saveHall(fresh);

    expect(trimmed.tables.map((table) => table.name)).toEqual(['A', 'C']);

    // A table off the plan is refused, by its width and by its depth; one at the edge fits.
    await expect(
      client.outlet.saveHall({
        ...trimmed,
        tables: [...trimmed.tables, { ...square, name: 'Off', x: 37, y: 0 }],
      }),
    ).rejects.toMatchObject({
      status: 400,
      data: {
        issues: [{ message: 'Table Off is off the 40 × 24 floor plan', path: ['tables'] }],
      },
    });
    await expect(
      client.outlet.saveHall({
        ...trimmed,
        tables: [...trimmed.tables, { ...square, name: 'Low', x: 0, y: 21 }],
      }),
    ).rejects.toMatchObject({
      data: { issues: [{ message: 'Table Low is off the 40 × 24 floor plan' }] },
    });

    // A table on the plan but outside the walls still saves: the editor only warns of it.
    const outside = await client.outlet.saveHall({
      ...trimmed,
      outline: [
        { x: 0, y: 0 },
        { x: 30, y: 0 },
        { x: 30, y: 24 },
        { x: 0, y: 24 },
      ],
      tables: [
        ...trimmed.tables.filter((table) => table.name !== 'C'),
        { ...square, name: 'Out', x: 36, y: 20 },
      ],
    });

    expect(outside.tables.map(({ name, x, y }) => ({ name, x, y }))).toEqual([
      { name: 'A', x: 20, y: 10 },
      { name: 'Out', x: 36, y: 20 },
    ]);

    // Renamed or opened to whole-room bookings from its panel, its plan's version moves on.
    await expect(
      client.outlet.updateHall({ id: hall.id, name: 'Patio', bookable: true }),
    ).resolves.toMatchObject({ name: 'Patio', bookable: true, version: outside.version + 1 });
    await expect(client.outlet.saveHall(outside)).rejects.toMatchObject({ code: 'PLAN_CHANGED' });
    await expect(client.outlet.tables({ outletId: outlet.id })).resolves.toHaveLength(2);
  });

  it('keeps a table with an open check on the floor, and its name on the check', async () => {
    const { client, outlet } = await floor();

    const [table, other] = await client.outlet.addTables({
      outletId: outlet.id,
      names: ['5', '6'],
    });

    const check = await client.check.open({ outletId: outlet.id, tableId: table?.id ?? '' });
    const plan = await client.outlet.hall({ id: table?.hallId ?? '' });

    expect(check).toMatchObject({ tableId: table?.id, tableName: '5' });
    await expect(
      client.check.update({ id: check.id, tableId: other?.id ?? '' }),
    ).resolves.toMatchObject({ tableName: '6' });
    await expect(
      client.outlet.saveHall({ ...plan, tables: plan.tables.slice(0, 1) }),
    ).rejects.toMatchObject({ code: 'TABLE_IN_USE', data: { check: check.number } });
    await expect(client.outlet.removeHall({ id: plan.id })).rejects.toMatchObject({
      code: 'TABLE_IN_USE',
    });

    await client.check.void({ id: check.id, reason: 'Left' });
    await client.outlet.saveHall({ ...plan, tables: plan.tables.slice(0, 1) });

    await expect(client.check.get({ id: check.id })).resolves.toMatchObject({ tableName: '6' });
    await expect(
      client.check.open({ outletId: outlet.id, tableId: other?.id ?? '' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'outlet_table' } });

    // A removed table's name is free for a new one.
    await expect(
      client.outlet.addTables({ outletId: outlet.id, names: ['6'] }),
    ).resolves.toHaveLength(2);

    await client.outlet.removeHall({ id: plan.id });

    await expect(
      client.outlet.halls({ propertyId: outlet.propertyId, outletId: outlet.id }),
    ).resolves.toEqual([]);
    await expect(client.outlet.tables({ outletId: outlet.id })).resolves.toEqual([]);
  });
});
