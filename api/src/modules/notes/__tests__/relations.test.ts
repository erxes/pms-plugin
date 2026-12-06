import { describe, expect, it } from 'vite-plus/test';
import { clientAs, type Client, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

type Subject = Parameters<Client['note']['forRecord']>[0]['subject'];

const panelOf = async (client: Client, subject: Subject, propertyId: string) =>
  (await client.note.forRecord({ subject, propertyId })).groups.map((group) => ({
    relation: group.relation,
    label: group.label,
    bodies: group.notes.map((note) => note.body),
  }));

const setUp = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client, 3);

  const roomOf = (index: number) => {
    const room = place.rooms[index];

    return { id: room?.id ?? '', number: room?.number ?? '' };
  };

  return { client, place, roomOf };
};

describe('related notes', () => {
  it("shows the in-house stay's room, not the room the booking was made for", async () => {
    const { client, place, roomOf } = await setUp();
    const [assigned, actual] = [roomOf(0), roomOf(1)];

    const { id } = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: assigned.id,
      guests: [guest],
      confirm: true,
    });

    await client.note.add({
      propertyId: place.property.id,
      subject: { type: 'room', id: assigned.id },
      body: 'Booked room',
    });
    await client.note.add({
      propertyId: place.property.id,
      subject: { type: 'room', id: actual.id },
      body: 'Window sticks',
    });
    await client.stay.checkIn({ reservationId: id, roomId: actual.id });

    expect(await panelOf(client, { type: 'reservation', id }, place.property.id)).toEqual([
      expect.objectContaining({ relation: 'own' }),
      { relation: 'room', label: actual.number, bodies: ['Window sticks'] },
    ]);
  });

  it("shows the stay's room, reservation and guest on its checkout cleaning task and folio", async () => {
    const { client, place, roomOf } = await setUp();
    const room = roomOf(0);

    const { id } = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: room.id,
      guests: [guest],
      confirm: true,
    });

    const reservation = await client.reservation.get({ id });
    const guestId = reservation.guests[0]?.customerId ?? '';

    await client.note.add({
      propertyId: place.property.id,
      subject: { type: 'reservation', id },
      body: 'Late arrival',
    });
    await client.note.add({
      propertyId: place.property.id,
      subject: { type: 'room', id: room.id },
      body: 'Window sticks',
    });
    await client.note.add({
      propertyId: place.property.id,
      subject: { type: 'guest', id: guestId },
      body: 'Prefers tea',
    });

    const stay = await client.stay.checkIn({ reservationId: id });

    const { folio } = await client.reservation.get({ id });

    await client.payment.record({
      folioId: folio.id,
      method: 'cash',
      amount: folio.totals.balance,
      reference: 'RCPT-1',
    });
    await client.stay.checkOut({ id: stay.id });

    const { items } = await client.housekeeping.list({ propertyId: place.property.id });
    const task = items.find((item) => item.type === 'checkout');

    const chain = [
      { relation: 'reservation', label: reservation.number, bodies: ['Late arrival'] },
      { relation: 'room', label: room.number, bodies: ['Window sticks'] },
      { relation: 'guest', label: 'Bat Bold', bodies: ['Prefers tea'] },
    ];

    expect(
      await panelOf(client, { type: 'housekeeping_task', id: task?.id ?? '' }, place.property.id),
    ).toEqual([expect.objectContaining({ relation: 'own' }), chain[1], chain[0], chain[2]]);
    expect(
      await panelOf(client, { type: 'folio', id: reservation.folio.id }, place.property.id),
    ).toEqual([expect.objectContaining({ relation: 'own' }), ...chain]);
  });

  it("shows the group's notes on its master folio", async () => {
    const { client, place } = await setUp();

    const { groupId } = await client.reservation.createGroup({
      ...stayOf(place, 0, 1),
      groupName: 'Choir',
      stage: 'confirm',
      masterFolio: true,
      rooms: place.rooms.slice(0, 2).map((room, i) => ({
        roomTypeId: place.roomType.id,
        ratePlanId: place.plan.id,
        roomId: room.id,
        guest: { firstName: `Singer ${i + 1}` },
      })),
    });

    const { masterFolio } = await client.reservation.getGroup({
      propertyId: place.property.id,
      groupId,
    });

    await client.note.add({
      propertyId: place.property.id,
      subject: { type: 'group', id: groupId },
      body: 'Company pays',
    });

    expect(
      await panelOf(client, { type: 'folio', id: masterFolio?.id ?? '' }, place.property.id),
    ).toEqual([
      expect.objectContaining({ relation: 'own' }),
      { relation: 'group', label: 'Choir', bodies: ['Company pays'] },
    ]);
  });
});
