import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { estate } from '#/test/estate.ts';
import { guest, stayOf } from '#/test/helpers.ts';

const refused = (propertyId: string | null) => ({
  defined: true,
  code: 'PROPERTY_ACCESS',
  data: { propertyId },
});

describe('notes scoped to their record’s property', () => {
  it('note.add on a B reservation with propertyId A is not found', async () => {
    const { owner, a, b } = await estate();
    const theirs = await owner.reservation.create({ ...stayOf(b, 1, 2), guests: [guest] });
    const subject = { type: 'reservation' as const, id: theirs.id };

    await expect(
      owner.note.add({ propertyId: a.property.id, subject, body: 'Late arrival' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'reservation' } });
    await expect(
      a.staff.note.add({ propertyId: b.property.id, subject, body: 'Late arrival' }),
    ).rejects.toMatchObject(refused(b.property.id));
    await expect(
      a.staff.note.forRecord({ propertyId: a.property.id, subject }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'reservation' } });
  });

  it('a reservation note of B is NOT_FOUND for A staff', async () => {
    const { owner, a, b } = await estate();
    const theirs = await owner.reservation.create({ ...stayOf(b, 1, 2), guests: [guest] });

    const note = await owner.note.add({
      propertyId: b.property.id,
      subject: { type: 'reservation', id: theirs.id },
      body: 'Late arrival',
    });

    await expect(
      a.staff.note.update({ id: note.id, propertyId: a.property.id, body: 'Changed' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'note' } });
    await expect(a.staff.note.update({ id: note.id, body: 'Changed' })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(a.staff.note.remove({ id: note.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(b.staff.note.update({ id: note.id, body: 'Changed' })).resolves.toMatchObject({
      body: 'Changed',
    });
  });

  it('a guest note stays editable for Property A staff', async () => {
    const { owner, a, b } = await estate();
    const person = await owner.guest.create({ firstName: 'Saran' });
    const subject = { type: 'guest' as const, id: person.customerId };

    const note = await b.staff.note.add({
      propertyId: b.property.id,
      subject,
      body: 'Allergic to nuts',
    });

    await expect(
      a.staff.note.update({ id: note.id, body: 'Nuts and eggs' }),
    ).resolves.toMatchObject({ body: 'Nuts and eggs' });
    await expect(
      a.staff.note.forRecord({ propertyId: a.property.id, subject }),
    ).resolves.toMatchObject({ groups: [{ notes: [{ body: 'Nuts and eggs' }] }] });
    await expect(a.staff.note.remove({ id: note.id, propertyId: a.property.id })).resolves.toEqual({
      id: note.id,
    });
  });

  it('guards a note kept at no property through its subject unless that is a guest', async () => {
    const { owner, org, a, b } = await estate();
    const room = { type: 'room' as const, id: b.rooms[0]?.id ?? '' };
    const note = await owner.note.add({ propertyId: b.property.id, subject: room, body: 'Leaky' });

    // A note saved before notes kept their subject's property.
    await withOrg(org, (tx) =>
      tx.execute(sql`update pms_notes set property_id = null where id = ${note.id}`),
    );

    await expect(a.staff.note.update({ id: note.id, body: 'Fixed' })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(a.staff.note.remove({ id: note.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(
      owner.note.update({ id: note.id, propertyId: a.property.id, body: 'Fixed' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'note' } });
    await expect(b.staff.note.update({ id: note.id, body: 'Fixed' })).resolves.toMatchObject({
      body: 'Fixed',
    });
  });

  it('note.forRecord omits related notes from B', async () => {
    const { owner, org, a, b } = await estate();
    const groupId = 'legacy-group-1';

    // Two properties shared a group id before group ids were checked per property.
    const mine = await owner.reservation.create({ ...stayOf(a, 1, 2), guests: [guest] });
    const theirs = await owner.reservation.create({ ...stayOf(b, 1, 2), guests: [guest] });

    await withOrg(org, (tx) =>
      tx.execute(
        sql`update pms_reservations set group_id = ${groupId}, group_name = 'Choir' where id in (${mine.id}, ${theirs.id})`,
      ),
    );

    await owner.note.add({
      propertyId: b.property.id,
      subject: { type: 'group', id: groupId },
      body: 'B pays the bus',
    });
    await owner.note.add({
      propertyId: a.property.id,
      subject: { type: 'group', id: groupId },
      body: 'A pays the bus',
    });

    const { groups } = await a.staff.note.forRecord({
      propertyId: a.property.id,
      subject: { type: 'reservation', id: mine.id },
    });

    expect(groups.flatMap((group) => group.notes.map((note) => note.body))).toEqual([
      'A pays the bus',
    ]);
  });
});
