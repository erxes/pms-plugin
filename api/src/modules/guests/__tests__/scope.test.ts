import { describe, expect, it } from 'vite-plus/test';
import { estate } from '#/test/estate.ts';
import { stayOf } from '#/test/helpers.ts';

const refused = (propertyId: string | null) => ({
  defined: true,
  code: 'PROPERTY_ACCESS',
  data: { propertyId },
});

const inProperty = (propertyId: string) => ({
  match: 'all',
  rules: [{ path: 'subject.propertyId', op: 'eq', value: propertyId }],
});

const stays = (where?: ReturnType<typeof inProperty>) =>
  JSON.stringify({
    match: 'all',
    rules: [{ path: 'subject.related.pms.stays.count', op: 'gte', value: 1, where }],
  });

describe('guests shared by every property', () => {
  it('an assigned member reads a shared guest but lists and filters only their stays', async () => {
    const { owner, a, b } = await estate();
    const person = await owner.guest.create({ firstName: 'Saran' });
    const party = { customerId: person.customerId, guests: [{ customerId: person.customerId }] };

    for (const place of [a, b]) {
      const booked = await owner.reservation.create({
        ...stayOf(place, 0, 1),
        ...party,
        confirm: true,
      });

      await owner.stay.checkIn({ reservationId: booked.id, roomId: place.rooms[0]?.id });
    }

    await expect(a.staff.guest.get({ customerId: person.customerId })).resolves.toMatchObject({
      customerId: person.customerId,
    });

    const history = await a.staff.reservation.list({
      propertyId: a.property.id,
      customerId: person.customerId,
    });

    expect(history.items.map(({ propertyId }) => propertyId)).toEqual([a.property.id]);
    await expect(
      a.staff.reservation.list({ propertyId: b.property.id, customerId: person.customerId }),
    ).rejects.toMatchObject(refused(b.property.id));

    // Only a stay in B: A's staff do not find them by a stay they cannot see.
    const elsewhere = await owner.guest.create({ firstName: 'Tsetseg' });

    const booked = await owner.reservation.create({
      ...stayOf(b, 0, 1),
      customerId: elsewhere.customerId,
      guests: [{ customerId: elsewhere.customerId }],
      confirm: true,
    });

    await owner.stay.checkIn({ reservationId: booked.id, roomId: b.rooms[1]?.id });

    const found = async (client: typeof owner) =>
      (await client.guest.list({ filter: stays() })).items.map(({ customerId }) => customerId);

    await expect(found(owner)).resolves.toContain(elsewhere.customerId);
    await expect(found(a.staff)).resolves.not.toContain(elsewhere.customerId);
    await expect(found(a.staff)).resolves.toContain(person.customerId);
  });

  it('guest.list filter on Property B is refused for A staff', async () => {
    const { owner, a, b } = await estate();

    await expect(
      a.staff.guest.list({ filter: stays(inProperty(b.property.id)) }),
    ).rejects.toMatchObject(refused(b.property.id));
    await expect(
      a.staff.guest.list({ filter: stays(inProperty(a.property.id)) }),
    ).resolves.toMatchObject({ items: [] });
    await expect(
      owner.guest.list({ filter: stays(inProperty(b.property.id)) }),
    ).resolves.toMatchObject({ items: [] });
  });
});
