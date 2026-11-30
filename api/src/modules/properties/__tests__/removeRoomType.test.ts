import { describe, expect, it } from 'vite-plus/test';
import { auditOf, clientAs, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

describe('removing a room type', () => {
  it('deletes a type with no rooms and no bookings, with its prices', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 0);
    const id = place.roomType.id;

    await expect(client.roomType.remove({ id })).resolves.toEqual({ id, deleted: true });
    await expect(client.roomType.get({ id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(
      (await auditOf(org)).filter(
        ({ target_id, action }) => target_id === id && action === 'pms.room_type.deleted',
      ),
    ).toHaveLength(1);
  });

  it('refuses a type that still has rooms', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const id = place.roomType.id;

    await expect(client.roomType.remove({ id })).rejects.toMatchObject({
      code: 'ROOM_TYPE_HAS_ROOMS',
    });
    await expect(client.roomType.get({ id })).resolves.toMatchObject({ status: 'active' });
  });

  it('makes a type with bookings inactive once its rooms are gone', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const id = place.roomType.id;
    const roomId = place.rooms[0]?.id ?? '';

    const booked = await client.reservation.create({
      ...stayOf(place, 3, 5),
      guests: [guest],
      confirm: true,
    });

    await client.reservation.cancel({ id: booked.id, reason: 'Plans changed' });
    await client.room.remove({ id: roomId });

    await expect(client.roomType.remove({ id })).resolves.toEqual({ id, deleted: false });
    await expect(client.roomType.get({ id })).resolves.toMatchObject({ status: 'inactive' });
    await expect(client.reservation.get({ id: booked.id })).resolves.toMatchObject({
      roomTypeId: id,
    });
  });

  it('keeps it to members who manage properties', async () => {
    const org = newOrg();
    const place = await hotel(clientAs(org), 0);
    const id = place.roomType.id;

    await expect(
      clientAs(org, ['pms.property.view']).roomType.remove({ id }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(clientAs(newOrg()).roomType.remove({ id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
