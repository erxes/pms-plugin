import { describe, expect, it } from 'vite-plus/test';
import { addDays } from '#/lib/dates.ts';
import { CHECK_IN_NOTE_MAX, CHECK_IN_PREFIX } from '#/modules/notes/rules/limits.ts';
import { clientAs, type Client, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

type Subject = Parameters<Client['note']['forRecord']>[0]['subject'];

const ownBodies = async (client: Client, subject: Subject, propertyId: string) => {
  const { groups } = await client.note.forRecord({ subject, propertyId });

  return groups.find((group) => group.relation === 'own')?.notes.map((note) => note.body);
};

const setUp = async () => {
  const client = clientAs(newOrg());
  const place = await hotel(client, 2);

  return { client, place };
};

describe('notes typed into a form', () => {
  it("adds a booking's notes as a reservation note and no longer returns a notes field", async () => {
    const { client, place } = await setUp();

    const { id } = await client.reservation.create({
      ...stayOf(place, 0, 1),
      guests: [guest],
      notes: '  Late arrival after 23:00 ',
    });

    await expect(
      ownBodies(client, { type: 'reservation', id }, place.property.id),
    ).resolves.toEqual(['Late arrival after 23:00']);
    expect(await client.reservation.get({ id })).not.toHaveProperty('notes');
  });

  it('adds no note when the booking has none', async () => {
    const { client, place } = await setUp();

    const { id } = await client.reservation.create({ ...stayOf(place, 0, 1), guests: [guest] });

    await expect(
      ownBodies(client, { type: 'reservation', id }, place.property.id),
    ).resolves.toEqual([]);
  });

  it("adds a check-in's notes to the reservation, marked as from check-in", async () => {
    const { client, place } = await setUp();

    const { id } = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: place.rooms[0]?.id,
      guests: [guest],
      confirm: true,
    });

    const stay = await client.stay.checkIn({ reservationId: id, notes: 'Extra pillow' });

    await expect(
      ownBodies(client, { type: 'reservation', id }, place.property.id),
    ).resolves.toEqual(['Check-in: Extra pillow']);
    expect(stay).not.toHaveProperty('notes');
  });

  it('takes check-in notes up to the longest that still makes an editable note', async () => {
    const { client, place } = await setUp();

    const { id } = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: place.rooms[0]?.id,
      guests: [guest],
      confirm: true,
    });

    const typed = 'x'.repeat(CHECK_IN_NOTE_MAX);

    await expect(
      client.stay.checkIn({ reservationId: id, notes: `${typed}x` }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await client.stay.checkIn({ reservationId: id, notes: typed });

    const { groups } = await client.note.forRecord({
      propertyId: place.property.id,
      subject: { type: 'reservation', id },
    });

    const [note] = groups[0]?.notes ?? [];
    const edited = (note?.body ?? '').replace('x', 'y');

    expect(note?.body).toBe(`${CHECK_IN_PREFIX}${typed}`);
    await expect(client.note.update({ id: note?.id ?? '', body: edited })).resolves.toMatchObject({
      body: edited,
    });
  });

  it("adds an imported booking's notes as a reservation note", async () => {
    const { client, place } = await setUp();
    const today = new Date().toISOString().slice(0, 10);

    const { id } = await client.reservation.import({
      externalReference: 'deal-7',
      propertyId: place.property.id,
      roomTypeId: place.roomType.id,
      ratePlanId: place.plan.id,
      checkIn: addDays(today, 10),
      checkOut: addDays(today, 12),
      status: 'confirmed',
      totalAmount: 200_000,
      createdAt: `${addDays(today, -5)}T09:00:00Z`,
      guests: [guest],
      notes: 'Paid at the old desk',
    });

    await expect(
      ownBodies(client, { type: 'reservation', id }, place.property.id),
    ).resolves.toEqual(['Paid at the old desk']);
  });

  it("adds a new room's notes as a room note", async () => {
    const { client, place } = await setUp();

    const room = await client.room.create({
      propertyId: place.property.id,
      roomTypeId: place.roomType.id,
      number: '301',
      notes: 'Leaky tap',
    });

    await expect(
      ownBodies(client, { type: 'room', id: room.id }, place.property.id),
    ).resolves.toEqual(['Leaky tap']);
    expect(room).not.toHaveProperty('notes');
  });

  it("adds a new guest's notes as a guest note, from the guest form or a booking", async () => {
    const { client, place } = await setUp();

    const saved = await client.guest.create({ firstName: 'Saraa', notes: 'Vegan' });

    const { id } = await client.reservation.create({
      ...stayOf(place, 0, 1),
      guests: [{ firstName: 'Dorj', notes: 'Quiet room' }],
    });

    const [booked] = (await client.reservation.get({ id })).guests;

    await expect(
      ownBodies(client, { type: 'guest', id: saved.customerId }, place.property.id),
    ).resolves.toEqual(['Vegan']);
    await expect(
      ownBodies(client, { type: 'guest', id: booked?.customerId ?? '' }, place.property.id),
    ).resolves.toEqual(['Quiet room']);
    expect(saved).not.toHaveProperty('notes');
  });
});

describe('typed notes again', () => {
  it('adds a guest import rerun with the same notes once, and new notes from it again', async () => {
    const { client, place } = await setUp();
    const person = { firstName: 'Saraa', email: 'saraa@example.com', createdAt: '2024-01-05' };

    await client.guest.import({ ...person, notes: 'Vegan' });
    await client.guest.import({ ...person, notes: ' Vegan ' });
    const { customerId } = await client.guest.import({ ...person, notes: 'Gluten free' });

    await expect(
      ownBodies(client, { type: 'guest', id: customerId }, place.property.id),
    ).resolves.toEqual(['Gluten free', 'Vegan']);
  });
});

describe('the old notes fields', () => {
  it('refuses a reservation change that only sends notes, and adds no note', async () => {
    const { client, place } = await setUp();
    const { id } = await client.reservation.create({ ...stayOf(place, 0, 1), guests: [guest] });

    // Sent as a variable, as a REST script would send it: the field is no longer typed.
    const onlyNotes = { id, notes: 'Late arrival' };
    const withRequests = { ...onlyNotes, specialRequests: 'Crib' };

    await expect(client.reservation.modify(onlyNotes)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(client.reservation.modify(withRequests)).resolves.toMatchObject({
      specialRequests: 'Crib',
    });

    await expect(
      ownBodies(client, { type: 'reservation', id }, place.property.id),
    ).resolves.toEqual([]);
  });

  it('finds a guest by the text of a guest note', async () => {
    const { client, place } = await setUp();
    const vegan = await client.guest.create({ firstName: 'Saraa' });
    await client.guest.create({ firstName: 'Dorj', notes: 'Quiet room' });

    await client.note.add({
      propertyId: place.property.id,
      subject: { type: 'guest', id: vegan.customerId },
      body: 'Vegan diet',
    });

    const filter = JSON.stringify({
      match: 'all',
      rules: [{ path: 'subject.notes', op: 'contains', value: 'vegan' }],
    });

    const { items } = await client.guest.list({ filter });

    expect(items.map((row) => row.customerId)).toEqual([vegan.customerId]);
  });
});
