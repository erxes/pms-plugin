import { readFileSync } from 'node:fs';
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { db, withOrg } from '#/db/client.ts';
import { customers } from '#/db/schema/customers.ts';
import { notes } from '#/db/schema/notes.ts';
import { rooms } from '#/db/schema/property.ts';
import { reservations, stays } from '#/db/schema/reservations.ts';
import { clientAs, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';
import { NOTE_MAX } from '../rules/limits.ts';

const MIGRATION = readFileSync(
  new URL('../../../../drizzle/0042_notes.sql', import.meta.url),
  'utf8',
);

/** The statements that copy the old notes columns into `pms_notes`. */
const backfill = () => {
  const block = MIGRATION.split('-- backfill:start')[1]?.split('-- backfill:end')[0] ?? '';

  return block
    .split('--> statement-breakpoint')
    .map((statement) => statement.trim())
    .filter(Boolean);
};

describe('moving the old notes into pms_notes', () => {
  it('makes one note per filled reservation, check-in, room and guest notes field', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);

    const { id } = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: place.rooms[0]?.id,
      guests: [guest],
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: id });
    const reservation = await client.reservation.get({ id });
    const roomId = reservation.roomId ?? '';
    const guestId = reservation.guests[0]?.customerId ?? '';

    await withOrg(org, async (tx) => {
      await tx.update(reservations).set({ notes: 'Late arrival' }).where(eq(reservations.id, id));
      await tx.update(stays).set({ notes: 'Passport copied' }).where(eq(stays.reservationId, id));
      await tx.update(rooms).set({ notes: 'Window sticks' }).where(eq(rooms.id, roomId));
      await tx
        .update(rooms)
        .set({ notes: '  ' })
        .where(eq(rooms.id, place.rooms[1]?.id ?? ''));
      await tx
        .update(customers)
        .set({ notes: 'Prefers tea' })
        .where(eq(customers.customerId, guestId));
    });

    await db.transaction(async (tx) => {
      for (const statement of backfill()) await tx.execute(sql.raw(statement));
    });

    const moved = await withOrg(org, (tx) =>
      tx
        .select({
          propertyId: notes.propertyId,
          subjectType: notes.subjectType,
          subjectId: notes.subjectId,
          body: notes.body,
          important: notes.important,
          createdBy: notes.createdBy,
        })
        .from(notes),
    );

    const propertyId = place.property.id;
    const plain = { important: false, createdBy: null };

    expect(moved).toHaveLength(4);
    expect(moved).toEqual(
      expect.arrayContaining([
        { ...plain, propertyId, subjectType: 'reservation', subjectId: id, body: 'Late arrival' },
        {
          ...plain,
          propertyId,
          subjectType: 'reservation',
          subjectId: id,
          body: 'Check-in: Passport copied',
        },
        { ...plain, propertyId, subjectType: 'room', subjectId: roomId, body: 'Window sticks' },
        {
          ...plain,
          propertyId: null,
          subjectType: 'guest',
          subjectId: guestId,
          body: 'Prefers tea',
        },
      ]),
    );

    const [stamps] = await withOrg(org, (tx) =>
      tx
        .select({
          createdAt: notes.createdAt,
          updatedAt: notes.updatedAt,
          source: rooms.updatedAt,
        })
        .from(notes)
        .innerJoin(rooms, eq(rooms.id, notes.subjectId))
        .where(eq(notes.subjectType, 'room')),
    );

    expect(stamps?.createdAt).toEqual(stamps?.source);
    expect(stamps?.updatedAt).toEqual(stamps?.source);
    expect(
      await client.note.forRecord({
        propertyId: place.property.id,
        subject: { type: 'reservation', id },
      }),
    ).toMatchObject({
      groups: [
        { relation: 'own', notes: [{}, {}] },
        { relation: 'room', notes: [{ body: 'Window sticks' }] },
        { relation: 'guest', notes: [{ body: 'Prefers tea' }] },
      ],
    });
  });

  it('keeps every character of a full check-in note, so it can still be saved', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);

    const { id } = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: place.rooms[0]?.id,
      guests: [guest],
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: id });
    await withOrg(org, (tx) =>
      tx
        .update(stays)
        .set({ notes: 'x'.repeat(NOTE_MAX) })
        .where(eq(stays.reservationId, id)),
    );
    await db.transaction(async (tx) => {
      for (const statement of backfill()) await tx.execute(sql.raw(statement));
    });

    const [note] =
      (
        await client.note.forRecord({
          propertyId: place.property.id,
          subject: { type: 'reservation', id },
        })
      ).groups[0]?.notes ?? [];

    expect(note?.body).toBe('x'.repeat(NOTE_MAX));
    await expect(
      client.note.update({ id: note?.id ?? '', body: note?.body ?? '' }),
    ).resolves.toMatchObject({ body: note?.body });
  });
});
