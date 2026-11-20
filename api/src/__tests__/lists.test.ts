import { describe, expect, it } from 'vite-plus/test';
import { clientAs, daysFromNow, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

const filter = (...rules: { path: string; op: string; value?: unknown }[]) =>
  JSON.stringify({ match: 'all', rules });

describe('every list takes the filter bar', () => {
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

    const numbers = async (input: Parameters<typeof client.reservation.list>[0]) =>
      (await client.reservation.list(input)).items.map((reservation) => reservation.number);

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
          filter: filter({ path: 'subject.balance', op: 'gt', value }),
        })
      ).items.map((listed) => listed.reservationId);

    await expect(balanceOver(1999)).resolves.toEqual([owing.id]);
    await expect(balanceOver(2000)).resolves.toEqual([]);
  });

  it('narrows rooms, housekeeping, maintenance and rate plans across properties', async () => {
    const client = clientAs(newOrg(), undefined, 'cleaner-1');
    const first = await hotel(client);
    const second = await hotel(client, 1);
    const room = first.rooms[0]?.id ?? '';

    await client.room.block({ roomId: room, reason: 'Leak' });

    const blocked = await client.room.list({
      filter: filter({ path: 'subject.state', op: 'in', value: ['out_of_order'] }),
    });

    expect(blocked.items.map((listed) => [listed.id, listed.state])).toEqual([
      [room, 'out_of_order'],
    ]);
    await expect(client.room.list({})).resolves.toMatchObject({ items: { length: 3 } });

    const mine = await client.housekeeping.create({
      roomId: second.rooms[0]?.id ?? '',
      priority: 'urgent',
      assigneeId: 'cleaner-1',
    });

    await client.housekeeping.create({ roomId: first.rooms[1]?.id ?? '' });

    const tasks = await client.housekeeping.list({
      filter: filter(
        { path: 'subject.assigneeId', op: 'in', value: ['me'] },
        { path: 'subject.propertyId', op: 'in', value: [second.property.id] },
      ),
    });

    expect(tasks.items.map((task) => task.id)).toEqual([mine.id]);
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
      filter: filter({ path: 'subject.category', op: 'eq', value: 'plumbing' }),
    });

    expect(orders.items.map((listed) => listed.number)).toEqual([order.number]);
    await expect(client.maintenance.list({ search: 'lamp' })).resolves.toMatchObject({
      items: [{ description: 'Lobby lamp' }],
    });
    await expect(client.maintenance.get({ id: order.id })).resolves.toMatchObject({
      roomNumber: '101',
    });

    const plans = await client.ratePlan.list({
      filter: filter(
        { path: 'subject.status', op: 'in', value: ['active'] },
        { path: 'subject.propertyId', op: 'in', value: [first.property.id] },
      ),
    });

    expect(plans.items.map((plan) => plan.id)).toEqual([first.plan.id]);
  });
});
