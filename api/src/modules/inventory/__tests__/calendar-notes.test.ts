import { describe, expect, it } from 'vite-plus/test';
import { clientAs, daysFromNow, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

const setUp = async () => {
  const client = clientAs(newOrg());
  const place = await hotel(client, 4);

  const { groupId } = await client.reservation.createGroup({
    ...stayOf(place, 0, 2),
    groupName: 'Choir',
    stage: 'confirm',
    rooms: place.rooms.slice(1, 3).map((room, i) => ({
      roomTypeId: place.roomType.id,
      ratePlanId: place.plan.id,
      roomId: room.id,
      guest: { firstName: `Singer ${i + 1}` },
    })),
  });

  const propertyId = place.property.id;
  const listed = await client.reservation.list({ propertyId, limit: 10 });

  const idIn = (index: number) =>
    listed.items.find((item) => item.roomId === place.rooms[index]?.id)?.id ?? '';

  const alone = await client.reservation.create({
    ...stayOf(place, 0, 2),
    roomId: place.rooms[3]?.id,
    guests: [guest],
    confirm: true,
  });

  const range = { propertyId: place.property.id, from: daysFromNow(0), to: daysFromNow(7) };

  return {
    client,
    propertyId,
    groupId,
    room202: idIn(1),
    room203: idIn(2),
    alone: alone.id,
    marks: async () => (await client.calendar.grid(range)).noteMarks,
    board: async () => {
      const { arrivals } = await client.stay.board({ propertyId: place.property.id });

      return Object.fromEntries(arrivals.map((row) => [row.id, row.note]));
    },
  };
};

describe('note marks on the calendar and the front desk', () => {
  it('marks a reservation with notes, and with an important one as important', async () => {
    const { client, room202, room203, alone, marks, propertyId } = await setUp();

    await client.note.add({
      propertyId,
      subject: { type: 'reservation', id: alone },
      body: 'Quiet room',
    });
    await client.note.add({
      propertyId,
      subject: { type: 'reservation', id: room202 },
      body: 'VIP',
      important: true,
    });
    await client.note.add({
      propertyId,
      subject: { type: 'reservation', id: room202 },
      body: 'Extra towel',
    });

    expect(await marks()).toEqual({ [alone]: 'note', [room202]: 'important' });
    expect((await marks())[room203]).toBeUndefined();
  });

  it("marks only room 202 for room 202's note, and every room for the group's note", async () => {
    const { client, groupId, room202, room203, alone, marks, board, propertyId } = await setUp();

    await client.note.add({
      propertyId,
      subject: { type: 'reservation', id: room202 },
      body: 'Late arrival after 23:00',
    });

    expect(await marks()).toEqual({ [room202]: 'note' });

    await client.note.add({
      propertyId,
      subject: { type: 'group', id: groupId },
      body: 'Company pays room charges. Guests pay extras.',
      important: true,
    });

    expect(await marks()).toEqual({ [room202]: 'important', [room203]: 'important' });
    expect(await board()).toEqual({
      [room202]: 'important',
      [room203]: 'important',
      [alone]: null,
    });
  });

  it('leaves out notes on the room or the guest, which are not about the booking', async () => {
    const { client, alone, marks, propertyId } = await setUp();
    const reservation = await client.reservation.get({ id: alone });

    await client.note.add({
      propertyId,
      subject: { type: 'room', id: reservation.roomId ?? '' },
      body: 'Window sticks',
    });
    await client.note.add({
      propertyId,
      subject: { type: 'guest', id: reservation.guests[0]?.customerId ?? '' },
      body: 'Prefers tea',
    });

    expect(await marks()).toEqual({});
  });
});
