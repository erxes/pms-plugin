import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { clientAs, daysFromNow, hotel, newOrg, stayOf } from '#/test/helpers.ts';

describe('rooms eligible for check-in', () => {
  it('keeps the assigned room and excludes dirty, unsold, blocked and overlapping rooms', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 6);
    const [assigned, available, dirty, unsold, blocked, occupiedLater] = place.rooms;

    await client.room.setStatus({ id: available?.id ?? '', status: 'inspected' });
    await client.room.setStatus({ id: dirty?.id ?? '', status: 'vacant_dirty' });
    await client.room.update({ id: unsold?.id ?? '', sellable: false });
    await client.room.block({
      roomId: blocked?.id ?? '',
      fromDate: daysFromNow(1),
      toDate: daysFromNow(2),
    });
    await client.reservation.create({
      ...stayOf(place, 1, 3),
      roomId: occupiedLater?.id,
      confirm: true,
    });
    await client.reservation.create({
      ...stayOf(place, 2, 3),
      roomId: available?.id,
      confirm: true,
    });

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 2),
      roomId: assigned?.id,
      confirm: true,
    });

    await expect(client.stay.checkInRooms({ reservationId: reservation.id })).resolves.toEqual({
      items: [
        { id: assigned?.id, number: '101', state: 'vacant_clean' },
        { id: available?.id, number: '102', state: 'inspected' },
      ],
    });
  });

  it('uses only remaining nights and keeps an assigned upgrade', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);

    const upgrade = await client.roomType.create({
      propertyId: place.property.id,
      code: 'SUP',
      name: 'Superior',
    });

    const room = await client.room.create({
      propertyId: place.property.id,
      roomTypeId: upgrade.id,
      number: '201',
    });

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 2),
      roomId: room.id,
      confirm: true,
    });

    await client.room.block({
      roomId: room.id,
      fromDate: daysFromNow(-1),
      toDate: daysFromNow(0),
    });
    await withOrg(org, (tx) =>
      tx
        .update(reservations)
        .set({ checkIn: daysFromNow(-1) })
        .where(eq(reservations.id, reservation.id)),
    );
    await client.inventoryHold.create(stayOf(place, 1, 3));

    await expect(client.stay.checkInRooms({ reservationId: reservation.id })).resolves.toEqual({
      items: [{ id: room.id, number: '201', state: 'vacant_clean' }],
    });
  });

  it('requires stay management permission and keeps other organisations’ bookings hidden', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const reservation = await client.reservation.create({ ...stayOf(place, 0, 1), confirm: true });
    const input = { reservationId: reservation.id };

    await expect(
      clientAs(org, [PERMISSIONS.reservationView]).stay.checkInRooms(input),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(clientAs(newOrg()).stay.checkInRooms(input)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('does not offer an overdue arrival a room still assigned to a past confirmed booking', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);
    const [assigned, free] = place.rooms;

    const prior = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: assigned?.id,
      confirm: true,
    });

    const late = await client.reservation.create({ ...stayOf(place, 0, 1), confirm: true });

    await withOrg(org, async (tx) => {
      await tx
        .update(reservations)
        .set({ checkIn: daysFromNow(-2), checkOut: daysFromNow(0) })
        .where(eq(reservations.id, prior.id));
      await tx
        .update(reservations)
        .set({ checkIn: daysFromNow(-1) })
        .where(eq(reservations.id, late.id));
    });

    await expect(client.stay.checkInRooms({ reservationId: late.id })).resolves.toMatchObject({
      items: [{ id: free?.id }],
    });
    await expect(
      client.stay.checkIn({ reservationId: late.id, roomId: assigned?.id }),
    ).rejects.toMatchObject({ code: 'ROOM_TAKEN', data: { number: prior.number } });
  });

  it('looks for rooms on the booked nights when the arrival is still in the future', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const [room] = place.rooms;

    await client.reservation.create({ ...stayOf(place, 0, 1), roomId: room?.id, confirm: true });

    const future = await client.reservation.create({ ...stayOf(place, 2, 3), confirm: true });

    await expect(client.stay.checkInRooms({ reservationId: future.id })).resolves.toEqual({
      items: [{ id: room?.id, number: '101', state: 'vacant_clean' }],
    });
  });

  it('offers no rooms once the final booked night is over', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const expired = await client.reservation.create({ ...stayOf(place, 0, 1), confirm: true });

    await withOrg(org, (tx) =>
      tx
        .update(reservations)
        .set({ checkIn: daysFromNow(-1), checkOut: daysFromNow(0) })
        .where(eq(reservations.id, expired.id)),
    );

    await expect(client.stay.checkInRooms({ reservationId: expired.id })).resolves.toEqual({
      items: [],
    });
  });
});
