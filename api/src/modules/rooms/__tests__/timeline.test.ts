import { describe, expect, it } from 'vite-plus/test';
import { clientAs, eventsOf, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

describe('room timeline', () => {
  it('says what each room became and why, in a sentence core says in Mongolian', async () => {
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
      'Room 101 is vacant and dirty: Set by hand: Guest left',
      'Room 101 is inspected: Set by hand: Checked',
      'Room 101 is out of order: Leak',
      'Room 101 is back in service: Clean it before selling',
    ]);
  });

  it('explains an unlabelled manual status change and an unlabelled room block', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const roomId = place.rooms[0]?.id ?? '';

    await client.room.setStatus({ id: roomId, status: 'inspected' });
    await client.room.block({ roomId, kind: 'out_of_service', reason: '' });

    const changes = (await eventsOf(org)).filter(({ type }) => type === 'pms.room.status_changed');

    expect(changes.map(({ summary, payload }) => [summary, payload.reason])).toEqual([
      ['Room 101 is inspected: Set by hand', 'Set by hand'],
      ['Room 101 is out of service', ''],
    ]);
  });

  it('puts property, room type and rate plan changes on their own timelines', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);

    await client.property.update({ id: place.property.id, city: 'Ulaanbaatar' });

    const events = await eventsOf(org);

    expect(
      events
        .filter((event) => event.entity_type === 'pms.property')
        .map((event) => [event.entity_id, event.type, event.link]),
    ).toEqual([
      [
        place.property.id,
        'pms.property.changed',
        `/pms/properties/${place.property.id}?property=${place.property.id}`,
      ],
      [
        place.property.id,
        'pms.property.changed',
        `/pms/properties/${place.property.id}?property=${place.property.id}`,
      ],
    ]);
    expect(events.find((event) => event.type === 'pms.room_type.changed')).toMatchObject({
      entity_type: 'pms.room_type',
      link: `/pms/room-types/${place.roomType.id}?property=${place.property.id}`,
    });
    expect(events.find((event) => event.type === 'pms.rate_plan.changed')).toMatchObject({
      entity_type: 'pms.rate_plan',
      link: `/pms/rates/${place.plan.id}?property=${place.property.id}`,
    });
  });
});

describe('room details', () => {
  it('keeps an assigned room sellable and occupied while allowing a room number edit', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const roomId = place.rooms[0]?.id ?? '';
    const propertyId = place.property.id;

    const suite = await client.roomType.create({ propertyId, code: 'STE', name: 'Suite' });

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId,
      guests: [guest],
      confirm: true,
    });

    const taken = { code: 'ROOM_RESERVED', data: { reservationId: reservation.id } };

    await expect(client.room.update({ id: roomId, sellable: false })).rejects.toMatchObject(taken);
    await expect(client.room.update({ id: roomId, roomTypeId: suite.id })).rejects.toMatchObject(
      taken,
    );
    await expect(
      client.room.update({
        id: roomId,
        roomTypeId: place.roomType.id,
        sellable: true,
        number: ' A-101 ',
      }),
    ).resolves.toMatchObject({ number: 'A-101', roomTypeId: place.roomType.id, sellable: true });

    await client.stay.checkIn({ reservationId: reservation.id });

    await expect(
      client.room.setStatus({ id: roomId, status: 'vacant_clean' }),
    ).rejects.toMatchObject({ code: 'ROOM_OCCUPIED' });
    await expect(client.room.get({ id: roomId })).resolves.toMatchObject({
      status: 'occupied',
      state: 'occupied',
      number: 'A-101',
    });
  });

  it('rejects blank, too-long and duplicate room numbers without changing the room', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const roomId = place.rooms[0]?.id ?? '';
    const fields = { propertyId: place.property.id, roomTypeId: place.roomType.id };

    await expect(client.room.create({ ...fields, number: '  ' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(client.room.update({ id: roomId, number: 'A'.repeat(31) })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(client.room.update({ id: roomId, number: ' 102 ' })).rejects.toMatchObject({
      code: 'TAKEN',
      data: { field: 'number' },
    });
    await expect(client.room.get({ id: roomId })).resolves.toMatchObject({ number: '101' });
  });

  it('rejects room types belonging to another property for creation and edits', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const other = await hotel(client, 1);
    const roomId = place.rooms[0]?.id ?? '';
    const roomTypeId = other.roomType.id;
    const refusal = { code: 'WRONG_PROPERTY', data: { field: 'roomTypeId' } };

    await expect(
      client.room.create({ propertyId: place.property.id, roomTypeId, number: '102' }),
    ).rejects.toMatchObject(refusal);
    await expect(client.room.update({ id: roomId, roomTypeId })).rejects.toMatchObject(refusal);
    await expect(client.room.get({ id: roomId })).resolves.toMatchObject({
      roomTypeId: place.roomType.id,
    });
  });
});
