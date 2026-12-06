import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import {
  ALL,
  auditEntriesOf,
  clientAs,
  type Client,
  guest,
  hotel,
  type Hotel,
  newOrg,
  stayOf,
} from '#/test/helpers.ts';

type Subject = Parameters<Client['note']['forRecord']>[0]['subject'];

const booked = async (client: Client, place: Hotel, room = 0) => {
  const { id } = await client.reservation.create({
    ...stayOf(place, 0, 1),
    roomId: place.rooms[room]?.id,
    guests: [guest],
    confirm: true,
  });

  return client.reservation.get({ id });
};

const setUp = async (permissions = ALL) => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client, 3);
  const reservation = await booked(client, place);

  return {
    org,
    client,
    place,
    reservation,
    subject: { type: 'reservation', id: reservation.id } satisfies Subject,
    limited: clientAs(org, permissions, `limited-${org}`),
  };
};

const groupsOf = async (client: Client, subject: Subject) =>
  (await client.note.forRecord({ subject })).groups;

const bodiesOf = async (client: Client, subject: Subject) =>
  (await groupsOf(client, subject)).map((group) => ({
    relation: group.relation,
    bodies: group.notes.map((note) => note.body),
  }));

const without = (...permissions: string[]) => ALL.filter((one) => !permissions.includes(one));

describe('notes on a record', () => {
  it('shows a note added to a reservation in its own group', async () => {
    const { client, reservation, subject } = await setUp();

    const note = await client.note.add({ subject, body: '  Allergic to nuts  ' });
    const [own] = await groupsOf(client, subject);

    expect(note).toMatchObject({ subject, body: 'Allergic to nuts', important: false });
    expect(own).toMatchObject({
      subject,
      label: reservation.number,
      relation: 'own',
      canWrite: true,
      notes: [note],
    });
  });

  it('returns the own group even when it has no notes', async () => {
    const { client, subject } = await setUp();

    expect(await groupsOf(client, subject)).toEqual([
      expect.objectContaining({ relation: 'own', notes: [] }),
    ]);
  });

  it('puts an important note before a newer plain one and keeps line breaks', async () => {
    const { client, subject } = await setUp();

    await client.note.add({ subject, body: 'VIP guest\nMeet at the door', important: true });
    await client.note.add({ subject, body: 'Extra towels' });

    expect(await bodiesOf(client, subject)).toEqual([
      { relation: 'own', bodies: ['VIP guest\nMeet at the door', 'Extra towels'] },
    ]);
  });

  it('refuses an empty body or one over 5000 characters, and edits one of 5000', async () => {
    const { client, subject } = await setUp();

    await expect(client.note.add({ subject, body: '   ' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(client.note.add({ subject, body: 'x'.repeat(5001) })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });

    const long = await client.note.add({ subject, body: 'x'.repeat(5000) });

    await expect(
      client.note.update({ id: long.id, body: 'y'.repeat(5000) }),
    ).resolves.toMatchObject({ body: 'y'.repeat(5000) });
  });

  it('takes a note on a checked-in reservation', async () => {
    const { client, reservation, subject } = await setUp();

    await client.stay.checkIn({ reservationId: reservation.id });
    await client.note.add({ subject, body: 'Asked for a late checkout' });

    expect(await bodiesOf(client, subject)).toEqual([
      { relation: 'own', bodies: ['Asked for a late checkout'] },
    ]);
  });

  it('shows the room and guest notes of a reservation as related', async () => {
    const { client, reservation, subject } = await setUp();
    const roomId = reservation.roomId ?? '';
    const guestId = reservation.guests[0]?.customerId ?? '';

    await client.note.add({ subject: { type: 'room', id: roomId }, body: 'Window sticks' });
    await client.note.add({ subject: { type: 'guest', id: guestId }, body: 'Prefers tea' });

    expect(await groupsOf(client, subject)).toMatchObject([
      { relation: 'own', notes: [] },
      { relation: 'room', label: reservation.roomNumber, notes: [{ body: 'Window sticks' }] },
      { relation: 'guest', label: reservation.guests[0]?.name, notes: [{ body: 'Prefers tea' }] },
    ]);
  });
});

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

  const listed = await client.reservation.list({ limit: 10 });

  const [room202, room203] = await Promise.all(
    place.rooms.slice(1, 3).map(async (room) => {
      const row = listed.items.find((item) => item.roomId === room.id);

      return client.reservation.get({ id: row?.id ?? '' });
    }),
  );

  return { client, groupId, room202, room203 };
};

describe('notes of a group', () => {
  it('shows one group note on every room and a room note only on its own room', async () => {
    const { client, groupId, room202, room203 } = await groupSetUp();

    const folioOf = (reservation: typeof room202) =>
      ({ type: 'folio', id: reservation?.folio.id ?? '' }) satisfies Subject;

    await client.note.add({
      subject: { type: 'group', id: groupId },
      body: 'Company pays room charges. Guests pay extras.',
    });
    await client.note.add({
      subject: { type: 'reservation', id: room202?.id ?? '' },
      body: 'Late arrival after 23:00',
    });

    const group = { relation: 'group', bodies: ['Company pays room charges. Guests pay extras.'] };

    expect(await bodiesOf(client, folioOf(room202))).toEqual([
      { relation: 'own', bodies: [] },
      { relation: 'reservation', bodies: ['Late arrival after 23:00'] },
      group,
    ]);
    expect(await bodiesOf(client, { type: 'reservation', id: room202?.id ?? '' })).toEqual([
      { relation: 'own', bodies: ['Late arrival after 23:00'] },
      group,
    ]);
    expect(await bodiesOf(client, folioOf(room203))).toEqual([
      { relation: 'own', bodies: [] },
      group,
    ]);
    expect((await groupsOf(client, folioOf(room203)))[1]?.label).toBe('Choir');
  });

  it("keeps showing a cancelled reservation's notes on its folio", async () => {
    const { client, room202 } = await groupSetUp();
    const id = room202?.id ?? '';

    await client.note.add({ subject: { type: 'reservation', id }, body: 'Paid cash at the desk' });
    await client.reservation.cancel({ id, reason: 'Plans changed' });

    expect(await bodiesOf(client, { type: 'folio', id: room202?.folio.id ?? '' })).toEqual([
      { relation: 'own', bodies: [] },
      { relation: 'reservation', bodies: ['Paid cash at the desk'] },
    ]);
  });
});

describe('who may read and write notes', () => {
  it('leaves out related groups the member may not view', async () => {
    const { client, reservation, subject, limited } = await setUp(without(PERMISSIONS.guestView));
    const guestId = reservation.guests[0]?.customerId ?? '';

    await client.note.add({ subject: { type: 'guest', id: guestId }, body: 'Prefers tea' });

    expect((await groupsOf(client, subject)).map((group) => group.relation)).toEqual([
      'own',
      'guest',
    ]);
    expect((await groupsOf(limited, subject)).map((group) => group.relation)).toEqual(['own']);
    await expect(
      limited.note.forRecord({ subject: { type: 'guest', id: guestId } }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED', data: { permission: PERMISSIONS.guestView } });
  });

  it('shows notes to a member who may not write them, without letting them write', async () => {
    const { client, subject, limited } = await setUp([PERMISSIONS.reservationView]);
    const note = await client.note.add({ subject, body: 'Quiet room please' });

    expect(await groupsOf(limited, subject)).toMatchObject([
      { relation: 'own', canWrite: false, notes: [{ body: 'Quiet room please' }] },
    ]);
    await expect(limited.note.add({ subject, body: 'Mine' })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
    await expect(limited.note.update({ id: note.id, body: 'Changed' })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
    await expect(limited.note.remove({ id: note.id })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
  });

  it('lets front desk with only the stay permission write a reservation note', async () => {
    const { subject, limited } = await setUp([PERMISSIONS.reservationView, PERMISSIONS.stayManage]);

    await expect(limited.note.add({ subject, body: 'Key card left' })).resolves.toMatchObject({
      body: 'Key card left',
    });
  });

  it('finds no record of another organisation or an unknown id', async () => {
    const { subject } = await setUp();
    const other = clientAs(newOrg());

    await expect(other.note.forRecord({ subject })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      data: { record: 'reservation' },
    });
    await expect(other.note.add({ subject, body: 'Hi' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      other.note.forRecord({ subject: { type: 'room', id: 'missing' } }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'room' } });
  });

  it("keeps another organisation's notes to itself", async () => {
    const { client, subject } = await setUp();
    const note = await client.note.add({ subject, body: 'Ours' });
    const other = clientAs(newOrg());

    await expect(other.note.update({ id: note.id, body: 'Theirs' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      data: { record: 'note' },
    });
    await expect(other.note.remove({ id: note.id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('changing a note', () => {
  it('records who changed it, removes it and audits each write', async () => {
    const { org, client, reservation, subject } = await setUp();
    const colleague = clientAs(org, ALL, 'user-colleague');
    const note = await client.note.add({ subject, body: 'Late arrival' });

    const changed = await colleague.note.update({
      id: note.id,
      body: 'Late arrival, 01:00',
      important: true,
    });

    expect(changed).toMatchObject({
      body: 'Late arrival, 01:00',
      important: true,
      createdBy: `user-${org}`,
      updatedBy: 'user-colleague',
    });
    await expect(colleague.note.remove({ id: note.id })).resolves.toEqual({ id: note.id });
    expect(await bodiesOf(client, subject)).toEqual([{ relation: 'own', bodies: [] }]);

    const audit = (await auditEntriesOf(org)).filter((entry) =>
      entry.action.startsWith('pms.note.'),
    );

    expect(audit).toEqual([
      expect.objectContaining({
        action: 'pms.note.added',
        targetType: 'reservation',
        targetId: reservation.id,
      }),
      expect.objectContaining({
        action: 'pms.note.changed',
        targetId: reservation.id,
        changes: {
          note: note.id,
          body: { from: 'Late arrival', to: 'Late arrival, 01:00' },
          important: { from: false, to: true },
        },
      }),
      expect.objectContaining({ action: 'pms.note.removed', targetId: reservation.id }),
    ]);
  });
});

describe('changing a note', () => {
  it('leaves a note untouched and unaudited when nothing changes', async () => {
    const { org, client, subject } = await setUp();
    const note = await client.note.add({ subject, body: 'Extra towels' });

    await expect(client.note.update({ id: note.id })).resolves.toEqual(note);
    await expect(client.note.update({ id: note.id, body: ' Extra towels ' })).resolves.toEqual(
      note,
    );

    const changed = (await auditEntriesOf(org)).filter(
      (entry) => entry.action === 'pms.note.changed',
    );

    expect(changed).toEqual([]);
  });
});
