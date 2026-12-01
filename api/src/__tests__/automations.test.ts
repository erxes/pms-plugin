import { PluginManifest } from '@erxes/core-contract';
import { describe, expect, it } from 'vite-plus/test';
import { manifest } from '#/core.ts';
import { clientAs, eventsOf, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

const declared = PluginManifest.parse(manifest).events ?? [];

const keysOf = (type: string) =>
  declared.find((event) => event.type === type)?.fields?.map((field) => field.key);

describe('events for automations', () => {
  it('declares the data of every event, in a manifest core accepts', () => {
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
    const otherRoom = place.rooms[1]?.id ?? '';

    await client.room.setStatus({ id: otherRoom, status: 'vacant_dirty' });

    const task = await client.housekeeping.create({ roomId: otherRoom, type: 'deep_clean' });

    await client.housekeeping.complete({ id: task.id });

    const order = await client.maintenance.create({
      propertyId: place.property.id,
      roomId: otherRoom,
      category: 'plumbing',
      description: 'The shower leaks',
      outOfOrder: false,
    });

    await client.maintenance.start({ id: order.id });
    await client.maintenance.complete({ id: order.id });

    const later = await client.reservation.create(stayOf(place, 5, 6));

    await client.reservation.cancel({ id: later.id, reason: 'Plans changed' });
    await client.property.update({ id: place.property.id, name: 'Renamed Hotel' });

    const sent = await eventsOf(org);

    expect(new Set(sent.map((event) => event.type))).toEqual(
      new Set([
        'pms.reservation.created',
        'pms.reservation.confirmed',
        'pms.reservation.cancelled',
        'pms.stay.checked_in',
        'pms.room.status_changed',
        'pms.housekeeping.task_created',
        'pms.housekeeping.task_completed',
        'pms.maintenance.order_created',
        'pms.maintenance.order_completed',
        'pms.folio.balance_changed',
        'pms.property.changed',
        'pms.room_type.changed',
        'pms.rate_plan.changed',
      ]),
    );

    // A confirmation letter can name the room type and count the nights.
    expect(sent.find((event) => event.type === 'pms.reservation.confirmed')?.payload).toMatchObject(
      {
        roomTypeName: place.roomType.name,
        nightCount: 2,
      },
    );

    for (const event of sent) {
      expect([event.type, Object.keys(event.payload).toSorted()]).toEqual([
        event.type,
        (keysOf(event.type) ?? []).toSorted(),
      ]);
    }
  });
});
