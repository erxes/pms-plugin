import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { clientAs, hotel, newOrg, stayOf } from '#/test/helpers.ts';

const reservationCount = (op: 'eq' | 'gte', value: number) =>
  JSON.stringify({
    match: 'all',
    rules: [{ path: 'subject.related.pms.reservations.count', op, value }],
  });

describe('guests by reservations made', () => {
  it('counts reservations under the booker, including cancelled reservations', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const booker = await client.guest.create({ firstName: 'Booker' });
    const roomGuest = await client.guest.create({ firstName: 'Room guest' });

    for (let day = 1; day <= 5; day += 1) {
      const reservation = await client.reservation.create({
        ...stayOf(place, day, day + 1),
        customerId: booker.customerId,
        guests: [{ customerId: booker.customerId }, { customerId: roomGuest.customerId }],
        confirm: true,
      });

      if (day === 5) await client.reservation.cancel({ id: reservation.id, reason: 'Changed' });
    }

    const filter = reservationCount('gte', 5);
    const frequent = await client.guest.list({ filter });
    const none = await client.guest.list({ filter: reservationCount('eq', 0) });

    expect(frequent.items.map((row) => row.customerId)).toEqual([booker.customerId]);
    expect(frequent.totalCount).toBe(1);
    expect(none.items.map((row) => row.customerId)).toEqual([roomGuest.customerId]);
    await expect(client.guest.list({ filter: reservationCount('gte', 6) })).resolves.toMatchObject({
      totalCount: 0,
    });
    await expect(clientAs(newOrg()).guest.list({ filter })).resolves.toMatchObject({ items: [] });
  });

  it('requires permission to see reservations', async () => {
    const client = clientAs(newOrg(), [PERMISSIONS.guestView, PERMISSIONS.propertyAll]);

    await expect(client.guest.list({ filter: reservationCount('gte', 5) })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: PERMISSIONS.reservationView },
    });
  });

  it('combines guest fields with conditions on the same reservation', async () => {
    const client = clientAs(newOrg());
    const hotelA = await hotel(client, 3);
    const hotelB = await hotel(client);
    const right = await client.guest.create({ firstName: 'Right', preferences: 'Quiet room' });
    const split = await client.guest.create({ firstName: 'Split', preferences: 'Quiet room' });
    const wrong = await client.guest.create({ firstName: 'Wrong', preferences: 'High floor' });

    for (const [place, person, channel] of [
      [hotelA, right, 'website'],
      [hotelA, split, 'phone'],
      [hotelB, split, 'website'],
      [hotelA, wrong, 'website'],
    ] as const) {
      await client.reservation.create({
        ...stayOf(place, 1, 2),
        customerId: person.customerId,
        guests: [{ customerId: person.customerId }],
        channel,
      });
    }

    const filter = JSON.stringify({
      match: 'all',
      rules: [
        { path: 'subject.preferences', op: 'contains', value: 'quiet' },
        {
          path: 'subject.related.pms.reservations.count',
          op: 'gte',
          value: 1,
          where: {
            match: 'all',
            rules: [
              { path: 'subject.propertyId', op: 'eq', value: hotelA.property.id },
              { path: 'subject.channel', op: 'eq', value: 'website' },
            ],
          },
        },
      ],
    });

    const { items, totalCount } = await client.guest.list({ filter });
    expect(items.map((row) => row.customerId)).toEqual([right.customerId]);
    expect(totalCount).toBe(1);
  });

  it('counts actual stays under the guest who checked in', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const booker = await client.guest.create({ firstName: 'Booker' });
    const guest = await client.guest.create({ firstName: 'Stayed' });
    const expected = await client.guest.create({ firstName: 'Expected' });

    const arrived = await client.reservation.create({
      ...stayOf(place, 0, 1),
      customerId: booker.customerId,
      guests: [{ customerId: guest.customerId }],
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: arrived.id, roomId: place.rooms[0]?.id });
    await client.reservation.create({
      ...stayOf(place, 1, 2),
      customerId: booker.customerId,
      guests: [{ customerId: expected.customerId }],
      confirm: true,
    });

    const filter = JSON.stringify({
      match: 'all',
      rules: [{ path: 'subject.related.pms.stays.count', op: 'gte', value: 1 }],
    });

    const { items } = await client.guest.list({ filter });
    expect(items.map((row) => row.customerId)).toEqual([guest.customerId]);
  });

  it('refuses document filters for a member without personal data access', async () => {
    const reader = clientAs(newOrg(), [PERMISSIONS.guestView, PERMISSIONS.propertyAll]);

    const filter = JSON.stringify({
      match: 'all',
      rules: [{ path: 'subject.documentType', op: 'eq', value: 'Passport' }],
    });

    await expect(reader.guest.list({ filter })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: PERMISSIONS.guestPersonal },
    });
  });
});
