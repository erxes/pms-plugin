import { describe, expect, it } from 'vite-plus/test';
import { TASK_STATUSES } from '#/db/schema/operations.ts';
import { type Client, clientAs, daysFromNow, hotel, newOrg } from '#/test/helpers.ts';

const notesOf = (items: { notes: string }[]) => items.map((task) => task.notes);

const pagesOf = async (client: Client, propertyId: string) => {
  const notes: string[] = [];
  let cursor: string | undefined;

  do {
    const page = await client.housekeeping.list({ propertyId, limit: 2, cursor });

    notes.push(...notesOf(page.items));
    cursor = page.nextCursor ?? undefined;
  } while (cursor);

  return notes;
};

describe('the housekeeping list order', () => {
  it('puts open work first by priority then deadline, and hides done work until asked', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);
    const propertyId = place.property.id;
    const [first, second] = place.rooms.map((room) => room.id ?? '');

    const add = (notes: string, priority: 'low' | 'normal' | 'high' | 'urgent', due?: number) =>
      client.housekeeping.create({
        roomId: notes.endsWith('b') ? (second ?? '') : (first ?? ''),
        notes,
        priority,
        dueAt: due === undefined ? null : `${daysFromNow(due)}T10:00:00Z`,
      });

    await add('low a', 'low', 0);
    await add('normal without deadline a', 'normal');
    await add('normal later b', 'normal', 2);
    await add('urgent b', 'urgent');
    await add('normal sooner a', 'normal', 1);

    const done = await add('done a', 'urgent', 0);
    const cancelled = await add('cancelled b', 'urgent', 0);

    await client.housekeeping.complete({ id: done.id });
    await client.housekeeping.cancel({ id: cancelled.id });

    const open = [
      'urgent b',
      'normal sooner a',
      'normal later b',
      'normal without deadline a',
      'low a',
    ];

    const listed = await client.housekeeping.list({ propertyId });

    expect(notesOf(listed.items)).toEqual(open);
    expect(listed.totalCount).toBe(5);
    await expect(pagesOf(client, propertyId)).resolves.toEqual(open);
    await expect(
      client.housekeeping
        .list({ propertyId, statuses: [...TASK_STATUSES] })
        .then(({ items }) => notesOf(items)),
    ).resolves.toEqual([...open, 'cancelled b', 'done a']);
    await expect(
      client.housekeeping
        .list({
          propertyId,
          filter: JSON.stringify({
            match: 'all',
            rules: [{ path: 'subject.status', op: 'in', value: ['done'] }],
          }),
        })
        .then(({ items }) => notesOf(items)),
    ).resolves.toEqual(['done a']);
  });
});
