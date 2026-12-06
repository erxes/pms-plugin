import { describe, expect, it } from 'vite-plus/test';
import { auditEntriesOf, clientAs, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

/** A restaurant with tables Window and Terrace, soup at 10 000 and tea at 2 000, no tax. */
const restaurant = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client);
  const outlet = await client.outlet.create({ propertyId: place.property.id, name: 'Restaurant' });

  const [window, terrace] = await client.outlet.addTables({
    outletId: outlet.id,
    names: ['Window', 'Terrace'],
  });

  const soup = await client.outlet.addItem({ outletId: outlet.id, name: 'Soup', price: 10_000_00 });
  const tea = await client.outlet.addItem({ outletId: outlet.id, name: 'Tea', price: 2_000_00 });

  const withLines = async (itemIds: string[], tableId: string | null = null) => {
    const check = await client.check.open({ outletId: outlet.id, tableId, covers: 2 });

    for (const itemId of itemIds) await client.check.addLine({ checkId: check.id, itemId });

    return check;
  };

  return {
    org,
    client,
    place,
    outlet,
    soup,
    tea,
    withLines,
    window: window?.id ?? '',
    terrace: terrace?.id ?? '',
  };
};

describe('finding checks', () => {
  it('searches by number, table, room and guest, and pages them newest first', async () => {
    const { client, place, soup, withLines, window } = await restaurant();

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 2),
      roomId: place.rooms[0]?.id,
      guests: [guest],
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: reservation.id });

    const atTable = await withLines([soup.id], window);
    const roomed = await withLines([soup.id]);
    const walkIn = await withLines([soup.id]);

    await client.check.chargeToRoom({ id: roomed.id, reservationId: reservation.id });

    const { guestName } = await client.check.get({ id: roomed.id });

    const found = async (search: string) =>
      (await client.check.list({ propertyId: place.property.id, search })).items.map(
        (check) => check.id,
      );

    await expect(found(atTable.number)).resolves.toEqual([atTable.id]);
    await expect(found('Window')).resolves.toEqual([atTable.id]);
    await expect(found('101')).resolves.toEqual([roomed.id]);
    await expect(found(guestName ?? '')).resolves.toEqual([roomed.id]);

    const first = await client.check.list({ propertyId: place.property.id, limit: 2 });

    expect(first.items.map((check) => check.id)).toEqual([walkIn.id, roomed.id]);
    expect(first.nextCursor).toBe(roomed.id);
    await expect(
      client.check.list({
        propertyId: place.property.id,
        limit: 2,
        cursor: first.nextCursor ?? '',
      }),
    ).resolves.toMatchObject({ items: [{ id: atTable.id }], nextCursor: null });
  });

  it('names what is not there', async () => {
    const { client } = await restaurant();

    await expect(client.check.get({ id: 'missing' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'No such check',
      data: { record: 'check' },
    });
    await expect(client.check.void({ id: 'missing', reason: 'Gone' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      data: { record: 'check' },
    });
    await expect(client.check.open({ outletId: 'missing' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'No such outlet',
      data: { record: 'outlet' },
    });
    await expect(
      client.outlet.addItem({ outletId: 'missing', name: 'Tea', price: 1_00 }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'outlet' } });
    await expect(client.outlet.getItem({ id: 'missing' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'No such outlet item',
      data: { record: 'outlet_item' },
    });
    await expect(client.check.updateLine({ id: 'missing', quantity: 2 })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'No such check line',
      data: { record: 'check_line' },
    });
  });
});

describe('changing a check', () => {
  it('moves it, clears its table or changes its covers, and asks for one of them', async () => {
    const { client, soup, withLines, window, terrace } = await restaurant();
    const check = await withLines([soup.id], window);

    await expect(client.check.update({ id: check.id })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      data: { issues: [{ message: 'Change at least one field' }] },
    });
    await expect(client.check.update({ id: check.id, covers: 4 })).resolves.toMatchObject({
      tableId: window,
      tableName: 'Window',
      covers: 4,
    });
    await expect(client.check.update({ id: check.id, tableId: terrace })).resolves.toMatchObject({
      tableId: terrace,
      tableName: 'Terrace',
      covers: 4,
    });
    await expect(client.check.update({ id: check.id, tableId: null })).resolves.toMatchObject({
      tableId: null,
      tableName: '',
      covers: 4,
    });
  });

  it('keeps what a voided check held on record', async () => {
    const { org, client, soup, tea, withLines } = await restaurant();
    const check = await withLines([soup.id, soup.id, tea.id]);

    const voided = await client.check.void({ id: check.id, reason: 'Left' });

    expect(voided).toMatchObject({ status: 'voided', voidReason: 'Left', total: 22_000_00 });
    await expect(auditEntriesOf(org)).resolves.toContainEqual({
      action: 'pms.check.voided',
      targetType: 'check',
      targetId: check.id,
      changes: {
        reason: 'Left',
        total: 22_000_00,
        lines: [
          { name: 'Soup', quantity: 2 },
          { name: 'Tea', quantity: 1 },
        ],
      },
    });
  });
});

describe('a check’s lines', () => {
  it('keeps a noted dish apart, sells only its outlet’s menu, and records a sent line removed', async () => {
    const { org, client, place, soup, withLines } = await restaurant();
    const check = await withLines([soup.id, soup.id]);

    await client.check.addLine({ checkId: check.id, itemId: soup.id, note: 'No salt' });

    const bar = await client.outlet.create({ propertyId: place.property.id, name: 'Bar' });
    const beer = await client.outlet.addItem({ outletId: bar.id, name: 'Beer', price: 5_000_00 });

    await expect(
      client.check.addLine({ checkId: check.id, itemId: beer.id }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'No such outlet item',
      data: { record: 'outlet_item' },
    });

    const { lines } = await client.check.get({ id: check.id });

    expect(lines.map(({ name, quantity, note }) => ({ name, quantity, note }))).toEqual([
      { name: 'Soup', quantity: 2, note: '' },
      { name: 'Soup', quantity: 1, note: 'No salt' },
    ]);

    await client.check.send({ id: check.id });

    const sent = lines[0]?.id ?? '';

    await expect(client.check.removeLine({ id: sent })).rejects.toMatchObject({
      code: 'REASON_REQUIRED',
      message: 'Soup went to the kitchen: say why it comes off',
    });
    await client.check.removeLine({ id: sent, reason: 'Spilled' });
    await expect(auditEntriesOf(org)).resolves.toContainEqual({
      action: 'pms.check.line_removed',
      targetType: 'check',
      targetId: check.id,
      changes: { name: 'Soup', quantity: 2, status: 'sent', reason: 'Spilled' },
    });
  });

  it('splits whole lines and parts of several at once, each line named once', async () => {
    const { client, outlet, soup, tea, withLines, window } = await restaurant();
    const bun = await client.outlet.addItem({ outletId: outlet.id, name: 'Bun', price: 1_000_00 });
    const check = await withLines([soup.id, soup.id, soup.id, tea.id, tea.id, bun.id], window);
    const other = await withLines([tea.id]);
    const [soups, teas, buns] = (await client.check.get({ id: check.id })).lines;
    const [stranger] = (await client.check.get({ id: other.id })).lines;
    const soupId = soups?.id ?? '';

    await expect(
      client.check.split({
        id: check.id,
        lines: [
          { id: soupId, quantity: 1 },
          { id: soupId, quantity: 1 },
        ],
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      data: { issues: [{ message: 'Name each line once' }] },
    });
    await expect(
      client.check.split({ id: check.id, lines: [{ id: stranger?.id ?? '', quantity: 1 }] }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'check_line' } });

    const split = await client.check.split({
      id: check.id,
      lines: [
        { id: soupId, quantity: 1 },
        { id: teas?.id ?? '', quantity: 1 },
        { id: buns?.id ?? '', quantity: 1 },
      ],
    });

    const linesOf = async (id: string) =>
      (await client.check.get({ id })).lines
        .map(({ id: lineId, name, quantity }) => ({ lineId, name, quantity }))
        .toSorted((a, b) => a.name.localeCompare(b.name));

    expect(split).toMatchObject({ tableName: 'Window', total: 13_000_00 });
    await expect(linesOf(check.id)).resolves.toEqual([
      { lineId: soupId, name: 'Soup', quantity: 2 },
      { lineId: teas?.id, name: 'Tea', quantity: 1 },
    ]);
    await expect(linesOf(split.id)).resolves.toMatchObject([
      { lineId: buns?.id, name: 'Bun', quantity: 1 },
      { name: 'Soup', quantity: 1 },
      { name: 'Tea', quantity: 1 },
    ]);

    const alone = await client.check.split({
      id: split.id,
      lines: [{ id: buns?.id ?? '', quantity: 1 }],
    });

    await expect(linesOf(alone.id)).resolves.toEqual([
      { lineId: buns?.id, name: 'Bun', quantity: 1 },
    ]);
  });
});
