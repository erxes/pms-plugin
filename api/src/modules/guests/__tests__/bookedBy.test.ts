import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { clientAs, hotel, newOrg, stayOf } from '#/test/helpers.ts';

const bookedBy = (value: 'company' | 'individual') =>
  JSON.stringify({ match: 'all', rules: [{ path: 'subject.bookedBy', op: 'eq', value }] });

describe('guests by who booked', () => {
  it('includes bookers and room guests once for each kind of booking they have', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);

    const [agent, colleague, returning, privateGuest] = await Promise.all([
      client.guest.create({ firstName: 'Agent' }),
      client.guest.create({ firstName: 'Colleague' }),
      client.guest.create({ firstName: 'Returning' }),
      client.guest.create({ firstName: 'Private' }),
    ]);

    await client.guest.create({ firstName: 'No booking' });

    const group = await client.reservation.create({
      ...stayOf(place, 1, 2),
      customerId: agent.customerId,
      guests: [{ customerId: colleague.customerId }, { customerId: returning.customerId }],
    });

    await client.reservation.modify({ id: group.id, companyId: 'travel-company' });
    await client.reservation.create({
      ...stayOf(place, 3, 4),
      customerId: privateGuest.customerId,
      guests: [{ customerId: privateGuest.customerId }, { customerId: returning.customerId }],
    });

    const filter = bookedBy('company');
    const first = await client.guest.list({ filter, limit: 2 });
    expect(first.totalCount).toBe(3);
    expect(first.nextCursor).toEqual(expect.any(String));
    const next = await client.guest.list({ filter, limit: 2, cursor: first.nextCursor ?? '' });
    expect([...first.items, ...next.items].map((row) => row.name).toSorted()).toEqual([
      'Agent',
      'Colleague',
      'Returning',
    ]);
    expect(next.nextCursor).toBeNull();

    const individual = await client.guest.list({ filter: bookedBy('individual') });
    expect(individual.items.map((row) => row.name).toSorted()).toEqual(['Private', 'Returning']);
    await expect(client.guest.list({})).resolves.toMatchObject({ totalCount: 5 });
    await expect(client.guest.list({ filter, search: 'Private' })).resolves.toMatchObject({
      items: [],
    });
    await expect(clientAs(newOrg()).guest.list({ filter })).resolves.toMatchObject({ items: [] });
    await client.reservation.modify({ id: group.id, companyId: null });
    await expect(client.guest.list({ filter })).resolves.toMatchObject({ totalCount: 0 });
  });

  it('keeps reservation history behind the reservation permission', async () => {
    const org = newOrg();
    const reader = clientAs(org, [PERMISSIONS.guestView, PERMISSIONS.propertyAll]);
    await expect(reader.guest.list({})).resolves.toMatchObject({ items: [] });
    await expect(reader.guest.list({ filter: bookedBy('company') })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: PERMISSIONS.reservationView },
    });
    await expect(
      clientAs(org, []).guest.list({ filter: bookedBy('individual') }),
    ).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: PERMISSIONS.guestView },
    });
  });
});
