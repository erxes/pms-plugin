import { describe, expect, it } from 'vite-plus/test';
import { clientAs, eventsOf, hotel, newOrg } from '#/test/helpers.ts';

describe('room timeline', () => {
  it('names room states in words on the room, as the rest of the UI does', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const roomId = place.rooms[0]?.id ?? '';

    await client.room.setStatus({ id: roomId, status: 'vacant_dirty', reason: 'Guest left' });
    await client.room.setStatus({ id: roomId, status: 'inspected', reason: 'Checked' });

    const block = await client.room.block({ roomId, reason: 'Leak' });

    await client.room.unblock({ id: block.id });

    const onRoom = (await eventsOf(org)).filter(
      (event) => event.entity_type === 'pms.room' && event.entity_id === roomId,
    );

    expect(
      onRoom
        .filter((event) => event.type === 'pms.room.status_changed')
        .map((event) => event.summary),
    ).toEqual([
      'Room 101: Vacant clean to Vacant dirty (Guest left)',
      'Room 101: Vacant dirty to Inspected (Checked)',
      'Room 101: Inspected to Out of order (Leak)',
      'Room 101: Out of order to Vacant dirty (Back in service: clean before selling)',
    ]);
  });

  it('puts a change to a property or a room type on its own timeline', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);

    await client.property.update({ id: place.property.id, city: 'Ulaanbaatar' });

    const events = await eventsOf(org);

    expect(
      events
        .filter((event) => event.entity_type === 'pms.property')
        .map((event) => [event.entity_id, event.type]),
    ).toEqual([
      [place.property.id, 'pms.property.changed'],
      [place.property.id, 'pms.property.changed'],
    ]);
    expect(
      events
        .filter((event) => event.type === 'pms.room_type.changed')
        .map((event) => event.entity_type),
    ).toEqual(['pms.room_type']);
  });
});
