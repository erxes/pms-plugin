import { describe, expect, it } from 'vite-plus/test';
import { clientAs, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

const NOTHING = { code: 'BAD_REQUEST', status: 400 };

/** A record without the time of its last change, which every update moves. */
const kept = <Row extends { updatedAt: Date }>({ updatedAt: _updatedAt, ...row }: Row) => row;

describe('an update changes only what it is sent', () => {
  it('keeps the fields a property update leaves out', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);

    const before = await client.property.update({
      id: place.property.id,
      type: 'resort',
      address: 'Peace Avenue 1',
      phone: '99001122',
      amenities: ['wifi'],
      checkInTime: '15:30',
      taxPercent: 10,
    });

    const after = await client.property.update({ id: place.property.id, name: 'Steppe Lodge' });

    expect(kept(after)).toEqual({ ...kept(before), name: 'Steppe Lodge' });
  });

  it('keeps the fields a room type, room or rate plan update leaves out', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const [room] = place.rooms;

    const roomType = await client.roomType.update({
      id: place.roomType.id,
      description: 'Garden view',
      maxAdults: 3,
      maxOccupancy: 3,
      amenities: ['balcony'],
    });

    expect(kept(await client.roomType.update({ id: place.roomType.id, name: 'Deluxe' }))).toEqual({
      ...kept(roomType),
      name: 'Deluxe',
    });

    const updatedRoom = await client.room.update({
      id: room?.id ?? '',
      floor: '2',
      sellable: false,
      building: 'East',
    });

    expect(kept(await client.room.update({ id: room?.id ?? '', number: '201' }))).toEqual({
      ...kept(updatedRoom),
      number: '201',
    });

    const plan = await client.ratePlan.update({
      id: place.plan.id,
      mealPlan: 'breakfast',
      minStay: 2,
      depositPercent: 30,
    });

    expect(
      kept(await client.ratePlan.update({ id: place.plan.id, name: 'With breakfast' })),
    ).toEqual({ ...kept(plan), name: 'With breakfast' });
  });

  it('keeps the fields a maintenance order or guest update leaves out', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);

    const order = await client.maintenance.create({
      propertyId: place.property.id,
      roomId: place.rooms[0]?.id ?? null,
      asset: 'Air conditioner',
      category: 'hvac',
      priority: 'high',
      description: 'Blows warm air',
    });

    expect(
      kept(
        await client.maintenance.update({ id: order.id, description: 'Blows warm air at night' }),
      ),
    ).toEqual({ ...kept(order), description: 'Blows warm air at night' });

    const created = await client.guest.create({
      ...guest,
      nationality: 'MN',
      documentType: 'passport',
      documentNumber: 'E1234567',
    });

    await expect(
      client.guest.update({ customerId: created.customerId, preferences: 'Late arrival' }),
    ).resolves.toMatchObject({
      nationality: 'MN',
      documentType: 'passport',
      documentNumber: 'E1234567',
      preferences: 'Late arrival',
    });
  });

  it('refuses an update that changes nothing with a 400', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: place.rooms[0]?.id,
      guests: [guest],
      confirm: true,
    });

    const stay = await client.stay.checkIn({ reservationId: reservation.id, idVerified: true });

    const booked = await client.reservation.create({
      ...stayOf(place, 3, 4),
      guests: [guest],
      confirm: true,
    });

    await expect(client.reservation.modify({ id: booked.id })).rejects.toMatchObject(NOTHING);
    await expect(client.settings.update({})).rejects.toMatchObject(NOTHING);
    await expect(client.stay.update({ id: stay.id })).rejects.toMatchObject(NOTHING);
    await expect(client.property.update({ id: place.property.id })).rejects.toMatchObject(NOTHING);
    await expect(client.room.update({ id: place.rooms[0]?.id ?? '' })).rejects.toMatchObject(
      NOTHING,
    );
  });
});
