import { describe, expect, it } from 'vite-plus/test';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';

describe('room history', () => {
  it('names room states in words, as the rest of the UI does', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const roomId = place.rooms[0]?.id ?? '';

    await client.room.setStatus({ id: roomId, status: 'vacant_dirty', reason: 'Guest left' });
    await client.room.setStatus({ id: roomId, status: 'inspected', reason: 'Checked' });

    const block = await client.room.block({ roomId, reason: 'Leak' });

    await client.room.unblock({ id: block.id });

    const { items } = await client.history.list({ entityType: 'room', entityId: roomId });

    expect(
      items
        .filter((entry) => entry.type === 'pms.room.status_changed')
        .map((entry) => entry.summary),
    ).toEqual([
      'Room 101: Out of order to Vacant dirty (Back in service: clean before selling)',
      'Room 101: Inspected to Out of order (Leak)',
      'Room 101: Vacant dirty to Inspected (Checked)',
      'Room 101: Vacant clean to Vacant dirty (Guest left)',
    ]);
  });
});
