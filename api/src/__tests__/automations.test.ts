import { PluginManifest } from '@erxes/core-contract';
import { describe, expect, it } from 'vite-plus/test';
import { manifest } from '#/core.ts';
import { clientAs, eventsOf, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

const declared = PluginManifest.parse(manifest).events ?? [];

const keysOf = (type: string) =>
  declared.find((event) => event.type === type)?.fields?.map((field) => field.key);

describe('events for automations', () => {
  it('declares the data of every event, in a manifest core accepts', () => {
    expect(declared.map((event) => event.type)).toEqual(
      manifest.activityTypes.map((look) => look.type),
    );
    expect(declared.filter((event) => !event.fields?.length)).toEqual([]);
  });

  it('sends exactly the data it declares', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const roomId = place.rooms[0]?.id ?? '';

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 2),
      roomId,
      guests: [guest],
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: reservation.id, idVerified: true });
    await client.room.setStatus({ id: place.rooms[1]?.id ?? '', status: 'vacant_dirty' });

    const later = await client.reservation.create(stayOf(place, 5, 6));

    await client.reservation.cancel({ id: later.id, reason: 'Plans changed' });
    await client.property.update({ id: place.property.id, name: 'Renamed Hotel' });

    const sent = await eventsOf(org);

    expect(new Set(sent.map((event) => event.type)).size).toBeGreaterThan(6);

    for (const event of sent) {
      expect([event.type, Object.keys(event.payload).toSorted()]).toEqual([
        event.type,
        (keysOf(event.type) ?? []).toSorted(),
      ]);
    }
  });
});
