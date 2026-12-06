import { describe, expect, it } from 'vite-plus/test';
import { sql } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { clientAs, daysFromNow, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

const filter = (...rules: { path: string; op: string; value?: unknown }[]) =>
  JSON.stringify({ match: 'all', rules });

type Paged = { limit: number; cursor?: string };

const by = (field: string, op: string, value: unknown) => ({
  filter: filter({ path: `subject.${field}`, op, value }),
});

describe('every list takes the filter bar', () => {
  it('counts what the filter matches on the first page only', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);

    for (const [from, to] of [
      [1, 2],
      [3, 4],
      [5, 6],
    ] as const) {
      await client.reservation.create({ ...stayOf(place, from, to), guests: [guest] });
    }

    await client.reservation.create({
      ...stayOf(place, 7, 8),
      guests: [{ firstName: 'Saraa', lastName: 'Dorj' }],
    });

    const lists = [
      (page: Paged) =>
        client.reservation.list({ ...page, search: 'bold', propertyId: place.property.id }),
      (page: Paged) =>
        client.folio.list({
          ...page,
          ...by('customerName', 'contains', 'bold'),
          propertyId: place.property.id,
        }),
      (page: Paged) => client.guest.list({ ...page, search: 'bold' }),
    ];

    for (const list of lists) {
      const first = await list({ limit: 2 });

      expect(first.items).toHaveLength(2);
      expect(first.totalCount).toBe(3);

      const rest = await list({ limit: 2, cursor: first.nextCursor ?? '' });

      expect(rest.items).toHaveLength(1);
      expect(rest).not.toHaveProperty('totalCount');
    }
  });

  it('narrows reservations, folios and guests', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);

    const soon = await client.reservation.create({
      ...stayOf(place, 1, 3),
      guests: [guest],
      confirm: true,
    });

    const later = await client.reservation.create({
      ...stayOf(place, 10, 12),
      guests: [{ firstName: 'Saraa', lastName: 'Dorj', phone: '99112233' }],
    });

    const numbers = async (
      input: Omit<Parameters<typeof client.reservation.list>[0], 'propertyId'>,
    ) =>
      (await client.reservation.list({ ...input, propertyId: place.property.id })).items.map(
        (reservation) => reservation.number,
      );

    await expect(
      numbers({ filter: filter({ path: 'subject.status', op: 'in', value: ['confirmed'] }) }),
    ).resolves.toEqual([soon.number]);
    await expect(
      numbers({ filter: filter({ path: 'subject.checkIn', op: 'gte', value: daysFromNow(5) }) }),
    ).resolves.toEqual([later.number]);
    await expect(
      numbers({ filter: filter({ path: 'subject.guestName', op: 'contains', value: 'saraa' }) }),
    ).resolves.toEqual([later.number]);
    await expect(numbers({ search: 'bold' })).resolves.toEqual([soon.number]);

    const folios = await client.folio.list({
      propertyId: place.property.id,
      filter: filter({ path: 'subject.reservationNumber', op: 'eq', value: later.number }),
    });

    expect(folios.items.map((folio) => folio.reservationNumber)).toEqual([later.number]);

    const guests = await client.guest.list({
      filter: filter({ path: 'subject.phone', op: 'starts_with', value: '9911' }),
    });

    expect(guests.items.map((person) => person.name)).toEqual(['Saraa Dorj']);
  });

  it('compares a balance as the member types it, in whole units of the currency', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);

    const owing = await client.reservation.create({
      ...stayOf(place, 1, 3),
      guests: [guest],
      confirm: true,
    });

    const { folio } = await client.reservation.get({ id: owing.id });

    // 200,000 in minor units: 2,000.00 as MNT is written.
    await client.folio.adjust({
      folioId: folio.id,
      kind: 'adjustment',
      description: 'Minibar',
      amount: 200_000,
    });

    const balanceOver = async (value: number) =>
      (
        await client.folio.list({
          propertyId: place.property.id,
          filter: filter({ path: 'subject.balance', op: 'gt', value }),
        })
      ).items.map((listed) => listed.reservationId);

    await expect(balanceOver(1999)).resolves.toEqual([owing.id]);
    await expect(balanceOver(2000)).resolves.toEqual([]);
  });

  it('finds folios by number, reservation or customer and keeps their totals across pages', async () => {
    const client = clientAs(newOrg());
    const first = await hotel(client);
    const second = await hotel(client);
    const owing = await client.reservation.create({ ...stayOf(first, 0, 1), guests: [guest] });
    const settled = await client.reservation.create({ ...stayOf(first, 0, 1) });
    const open = (await client.reservation.get({ id: owing.id })).folio;
    const closed = (await client.reservation.get({ id: settled.id })).folio;

    const minibar = await client.folio.adjust({
      folioId: open.id,
      description: 'Minibar',
      amount: 250_000,
    });

    await client.folio.adjust({ folioId: open.id, description: 'Taxi', amount: 200_000 });
    await client.folio.voidItem({ itemId: minibar.id, reason: 'Posted to the wrong room' });
    await client.payment.record({ folioId: open.id, method: 'cash', amount: 50_000 });
    await client.folio.setClosed({ id: closed.id, closed: true });

    const ids = async (input: Omit<Parameters<typeof client.folio.list>[0], 'propertyId'>) =>
      (await client.folio.list({ ...input, propertyId: first.property.id })).items.map(
        (folio) => folio.id,
      );

    for (const search of [open.number, owing.number, 'bold']) {
      await expect(ids({ search })).resolves.toEqual([open.id]);
    }

    await expect(ids(by('number', 'eq', open.number))).resolves.toEqual([open.id]);
    await expect(ids(by('customerName', 'contains', 'bold'))).resolves.toEqual([open.id]);
    await expect(ids(by('propertyId', 'in', [second.property.id]))).rejects.toMatchObject({
      code: 'INVALID_FILTER',
    });
    await expect(ids(by('status', 'in', ['closed']))).resolves.toEqual([closed.id]);
    await expect(ids(by('balance', 'eq', 1500))).resolves.toEqual([open.id]);
    await expect(ids(by('unsettled', 'eq', true))).resolves.toEqual([open.id]);
    await expect(ids(by('unsettled', 'eq', false))).resolves.toEqual([closed.id]);
    await expect(ids(by('closedAt', 'gte', daysFromNow(-1)))).resolves.toEqual([closed.id]);
    await expect(ids(by('createdAt', 'gte', daysFromNow(1)))).resolves.toEqual([]);
    await expect(ids({})).resolves.toEqual([closed.id, open.id]);
    await expect(client.folio.list({ propertyId: second.property.id })).resolves.toMatchObject({
      items: [],
    });
    await expect(ids({ status: 'closed' })).resolves.toEqual([closed.id]);
    await expect(ids({ unsettled: true })).resolves.toEqual([open.id]);

    const page = await client.folio.list({ propertyId: first.property.id, limit: 1 });

    expect(page.items).toMatchObject([
      { id: closed.id, totals: { charges: 0, paid: 0, refunded: 0, balance: 0 } },
    ]);
    expect(page.nextCursor).toBe(closed.id);
    await expect(
      client.folio.list({ propertyId: first.property.id, limit: 1, cursor: page.nextCursor ?? '' }),
    ).resolves.toMatchObject({
      items: [
        { id: open.id, totals: { charges: 200_000, paid: 50_000, refunded: 0, balance: 150_000 } },
      ],
      nextCursor: null,
    });
  });

  it('finds rooms by building and floor and filters out other types and unsellable rooms', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const other = await hotel(client, 1);

    const suite = await client.roomType.create({
      propertyId: place.property.id,
      code: 'STE',
      name: 'Suite',
    });

    const room = await client.room.create({
      propertyId: place.property.id,
      roomTypeId: suite.id,
      number: '210',
      floor: 'Mezzanine',
      building: 'West wing',
      sellable: false,
    });

    const ids = async (input: Partial<Parameters<typeof client.room.list>[0]>) =>
      (await client.room.list({ propertyId: place.property.id, ...input })).items.map(
        (listed) => listed.id,
      );

    for (const search of ['210', 'mezzanine', 'west wing']) {
      await expect(ids({ search })).resolves.toEqual([room.id]);
    }

    await expect(ids(by('number', 'eq', '210'))).resolves.toEqual([room.id]);
    await expect(ids(by('building', 'eq', 'West wing'))).resolves.toEqual([room.id]);
    await expect(ids(by('floor', 'eq', 'Mezzanine'))).resolves.toEqual([room.id]);
    await expect(ids(by('sellable', 'eq', false))).resolves.toEqual([room.id]);
    await expect(ids(by('roomTypeId', 'in', [suite.id]))).resolves.toEqual([room.id]);
    // A filter narrows the property's rooms; it never reaches another property's.
    await expect(ids(by('propertyId', 'in', [other.property.id]))).resolves.toEqual([]);
    await expect(ids({ propertyId: other.property.id })).resolves.toEqual([other.rooms[0]?.id]);
    await expect(ids({ roomTypeId: suite.id })).resolves.toEqual([room.id]);
  });

  it('flags the room list as capped only if another room matches the search', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 0);

    await withOrg(org, (tx) =>
      tx.execute(sql`
        insert into pms_rooms (id, org_id, property_id, room_type_id, number)
        select gen_random_uuid(), ${org}, ${place.property.id}, ${place.roomType.id}, 'East-' || lpad(n::text, 4, '0')
        from generate_series(1, 2000) as generated(n)
      `),
    );
    await client.room.create({
      propertyId: place.property.id,
      roomTypeId: place.roomType.id,
      number: 'West-0001',
    });

    const exact = await client.room.list({ propertyId: place.property.id, search: 'East-' });
    const over = await client.room.list({ propertyId: place.property.id });

    expect(exact.capped).toBe(false);
    expect(exact.items).toHaveLength(2000);
    expect(exact.items.at(-1)?.number).toBe('East-2000');
    expect(over.capped).toBe(true);
    expect(over.items.map((room) => room.id)).toEqual(exact.items.map((room) => room.id));
  });

  it('narrows rooms, housekeeping, maintenance and rate plans across properties', async () => {
    const client = clientAs(newOrg(), undefined, 'cleaner-1');
    const first = await hotel(client);
    const second = await hotel(client, 1);
    const room = first.rooms[0]?.id ?? '';

    await client.room.block({ roomId: room, reason: 'Leak' });

    const blocked = await client.room.list({
      propertyId: first.property.id,
      filter: filter({ path: 'subject.state', op: 'in', value: ['out_of_order'] }),
    });

    expect(blocked.items.map((listed) => [listed.id, listed.state])).toEqual([
      [room, 'out_of_order'],
    ]);
    await expect(client.room.list({ propertyId: first.property.id })).resolves.toMatchObject({
      items: { length: 2 },
    });
    await expect(client.room.list({ propertyId: second.property.id })).resolves.toMatchObject({
      items: { length: 1 },
    });

    const mine = await client.housekeeping.create({
      roomId: second.rooms[0]?.id ?? '',
      priority: 'urgent',
      assigneeId: 'cleaner-1',
    });

    await client.housekeeping.create({ roomId: first.rooms[1]?.id ?? '' });

    const tasks = await client.housekeeping.list({
      propertyId: second.property.id,
      filter: filter({ path: 'subject.assigneeId', op: 'in', value: ['me'] }),
    });

    expect(tasks.items.map((task) => task.id)).toEqual([mine.id]);
    await expect(
      client.housekeeping.list({
        propertyId: first.property.id,
        filter: filter({ path: 'subject.assigneeId', op: 'in', value: ['me'] }),
      }),
    ).resolves.toMatchObject({ items: [], totalCount: 0 });
    await expect(
      client.housekeeping.list({
        propertyId: second.property.id,
        filter: filter({ path: 'subject.propertyId', op: 'in', value: [second.property.id] }),
      }),
    ).rejects.toMatchObject({ code: 'INVALID_FILTER' });
    await expect(client.housekeeping.get({ id: mine.id })).resolves.toMatchObject({
      priority: 'urgent',
      roomNumber: '101',
      propertyName: 'Test Hotel',
    });

    const order = await client.maintenance.create({
      propertyId: first.property.id,
      roomId: room,
      description: 'Shower leaks',
      category: 'plumbing',
    });

    await client.maintenance.create({ propertyId: second.property.id, description: 'Lobby lamp' });

    const orders = await client.maintenance.list({
      propertyId: first.property.id,
      filter: filter({ path: 'subject.category', op: 'eq', value: 'plumbing' }),
    });

    expect(orders.items.map((listed) => listed.number)).toEqual([order.number]);
    await expect(
      client.maintenance.list({ propertyId: second.property.id, search: 'lamp' }),
    ).resolves.toMatchObject({ items: [{ description: 'Lobby lamp' }] });
    await expect(
      client.maintenance.list({ propertyId: first.property.id, search: 'lamp' }),
    ).resolves.toMatchObject({ items: [] });
    await expect(client.maintenance.get({ id: order.id })).resolves.toMatchObject({
      roomNumber: '101',
    });

    const plans = await client.ratePlan.list({
      propertyId: first.property.id,
      filter: filter(
        { path: 'subject.status', op: 'in', value: ['active'] },
        { path: 'subject.propertyId', op: 'in', value: [first.property.id] },
      ),
    });

    expect(plans.items.map((plan) => plan.id)).toEqual([first.plan.id]);
  });
});
