import type * as Sdk from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { rooms } from '#/db/schema/property.ts';
import { eventsTo } from '#/test/core-events.ts';
import { addCustomer, deleteInCore, mergeInCore } from '#/test/fake-core.ts';
import { auditEntriesOf, clientAs, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';
import { servedApp } from '#/test/website.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();

  return {
    ...sdk,
    verifyCoreEvent: (authorization: string | undefined, body: string) =>
      authorization === 'Bearer event'
        ? Promise.resolve(sdk.DeliveredEvent.parse(JSON.parse(body)))
        : Promise.reject(new Error('invalid signature')),
  };
});

const deliver = eventsTo(servedApp());
const gone = { code: 'NOT_FOUND', data: { record: 'note' } };

describe('notes of a deleted record', () => {
  it('deletes the notes of a guest erxes deleted', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const { id } = await client.reservation.create({ ...stayOf(place, 3, 4), guests: [guest] });
    const customerId = (await client.reservation.get({ id })).customerId ?? '';

    const note = await client.note.add({
      propertyId: place.property.id,
      subject: { type: 'guest', id: customerId },
      body: 'Passport E1234567',
    });

    deleteInCore(org, customerId);

    await expect(deliver(org, 'core.customer.deleted', { subjectId: customerId })).resolves.toBe(
      204,
    );
    await expect(client.note.remove({ id: note.id })).rejects.toMatchObject(gone);
  });

  it("moves a merged guest's notes to the guest kept", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const kept = addCustomer(org, { firstName: 'Bat', lastName: 'Bold' });
    const twin = await client.guest.create({ firstName: 'Bat', lastName: 'B.' });
    const place = await hotel(client);

    await client.note.add({
      propertyId: place.property.id,
      subject: { type: 'guest', id: twin.customerId },
      body: 'Vegan',
    });
    mergeInCore(org, kept.id, [twin.customerId]);

    await expect(
      deliver(org, 'core.customer.merged', {
        subjectId: kept.id,
        payload: { mergedIds: [twin.customerId] },
      }),
    ).resolves.toBe(204);

    const { groups } = await client.note.forRecord({
      propertyId: place.property.id,
      subject: { type: 'guest', id: kept.id },
    });

    expect(groups.map((group) => group.notes.map((note) => note.body))).toEqual([['Vegan']]);
  });

  it('deletes the notes of a room deleted for good', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);
    const id = place.rooms[1]?.id ?? '';

    const note = await client.note.add({
      propertyId: place.property.id,
      subject: { type: 'room', id },
      body: 'Window sticks',
    });

    await expect(client.room.remove({ id })).resolves.toEqual({ id, deleted: true });
    await expect(client.note.remove({ id: note.id })).rejects.toMatchObject(gone);
  });

  it('still changes and removes a note whose record is gone', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);
    const id = place.rooms[1]?.id ?? '';

    const note = await client.note.add({
      propertyId: place.property.id,
      subject: { type: 'room', id },
      body: 'Window sticks',
    });

    await withOrg(org, (tx) => tx.delete(rooms).where(eq(rooms.id, id)));

    await expect(client.note.update({ id: note.id, important: true })).resolves.toMatchObject({
      important: true,
    });
    await expect(client.note.remove({ id: note.id })).resolves.toEqual({ id: note.id });
    expect((await auditEntriesOf(org)).at(-1)).toMatchObject({
      action: 'pms.note.removed',
      targetType: 'property',
      targetId: place.property.id,
    });
  });
});
