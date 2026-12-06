import { describe, expect, it } from 'vite-plus/test';
import { clientAs, type Client, hotel, newOrg, stayOf } from '#/test/helpers.ts';

type Subject = Parameters<Client['note']['forRecord']>[0]['subject'];

const groupsOf = async (client: Client, subject: Subject, propertyId: string) =>
  (await client.note.forRecord({ subject, propertyId })).groups;

const bodiesOf = async (client: Client, subject: Subject, propertyId: string) =>
  (await groupsOf(client, subject, propertyId)).map((group) => ({
    relation: group.relation,
    bodies: group.notes.map((note) => note.body),
  }));

const groupSetUp = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client, 3);

  const { groupId } = await client.reservation.createGroup({
    ...stayOf(place, 0, 1),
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

  const [room202, room203] = await Promise.all(
    place.rooms.slice(1, 3).map(async (room) => {
      const row = listed.items.find((item) => item.roomId === room.id);

      return client.reservation.get({ id: row?.id ?? '' });
    }),
  );

  return { client, propertyId, groupId, room202, room203 };
};

describe('notes of a group', () => {
  it('shows one group note on every room and a room note only on its own room', async () => {
    const { client, groupId, room202, room203, propertyId } = await groupSetUp();

    const folioOf = (reservation: typeof room202) =>
      ({ type: 'folio', id: reservation?.folio.id ?? '' }) satisfies Subject;

    await client.note.add({
      propertyId,
      subject: { type: 'group', id: groupId },
      body: 'Company pays room charges. Guests pay extras.',
    });
    await client.note.add({
      propertyId,
      subject: { type: 'reservation', id: room202?.id ?? '' },
      body: 'Late arrival after 23:00',
    });

    const group = { relation: 'group', bodies: ['Company pays room charges. Guests pay extras.'] };

    expect(await bodiesOf(client, folioOf(room202), propertyId)).toEqual([
      { relation: 'own', bodies: [] },
      { relation: 'reservation', bodies: ['Late arrival after 23:00'] },
      group,
    ]);
    expect(
      await bodiesOf(client, { type: 'reservation', id: room202?.id ?? '' }, propertyId),
    ).toEqual([{ relation: 'own', bodies: ['Late arrival after 23:00'] }, group]);
    expect(await bodiesOf(client, folioOf(room203), propertyId)).toEqual([
      { relation: 'own', bodies: [] },
      group,
    ]);
    expect((await groupsOf(client, folioOf(room203), propertyId))[1]?.label).toBe('Choir');
  });

  it("keeps showing a cancelled reservation's notes on its folio", async () => {
    const { client, room202, propertyId } = await groupSetUp();
    const id = room202?.id ?? '';

    await client.note.add({
      propertyId,
      subject: { type: 'reservation', id },
      body: 'Paid cash at the desk',
    });
    await client.reservation.cancel({ id, reason: 'Plans changed' });

    expect(
      await bodiesOf(client, { type: 'folio', id: room202?.folio.id ?? '' }, propertyId),
    ).toEqual([
      { relation: 'own', bodies: [] },
      { relation: 'reservation', bodies: ['Paid cash at the desk'] },
    ]);
  });
});
