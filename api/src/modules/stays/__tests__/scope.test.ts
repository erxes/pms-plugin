import { describe, expect, it } from 'vite-plus/test';
import { estate } from '#/test/estate.ts';
import { type Client, guest, type Hotel, stayOf } from '#/test/helpers.ts';

const refused = (propertyId: string | null) => ({
  defined: true,
  code: 'PROPERTY_ACCESS',
  data: { propertyId },
});

/** A confirmed booking for tonight in the place's first room, checked in. */
const inHouse = async (client: Client, place: Hotel, room = 0) => {
  const booked = await client.reservation.create({
    ...stayOf(place, 0, 2),
    roomId: place.rooms[room]?.id,
    guests: [guest],
    confirm: true,
  });

  const stay = await client.stay.checkIn({ reservationId: booked.id });

  return { booked, stay };
};

describe('stays scoped to a property', () => {
  it('stay.move refuses a Property B room', async () => {
    const { owner, a, b } = await estate();
    const { stay } = await inHouse(owner, a);

    await expect(
      a.staff.stay.move({ id: stay.id, roomId: b.rooms[1]?.id ?? '' }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY', data: { field: 'roomId' } });
  });

  it('stay.checkIn refuses a Property B room', async () => {
    const { owner, a, b } = await estate();

    const booked = await owner.reservation.create({
      ...stayOf(a, 0, 1),
      guests: [guest],
      confirm: true,
    });

    await expect(
      a.staff.stay.checkIn({ reservationId: booked.id, roomId: b.rooms[0]?.id ?? '' }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY', data: { field: 'roomId' } });
  });

  it('stay.checkOut in A leaves B’s board unchanged', async () => {
    const { owner, a, b } = await estate();
    const { stay } = await inHouse(owner, a);

    await inHouse(owner, b);

    const before = await b.staff.stay.board({ propertyId: b.property.id });

    await a.staff.stay.checkOut({ id: stay.id, leaveBalance: true });

    await expect(b.staff.stay.board({ propertyId: b.property.id })).resolves.toEqual(before);
    await expect(a.staff.stay.board({ propertyId: a.property.id })).resolves.toMatchObject({
      inHouse: [],
    });
  });

  it('a stay of B is not read or changed through A', async () => {
    const { owner, a, b } = await estate();
    const { booked, stay } = await inHouse(owner, b);
    const no = refused(b.property.id);

    await expect(a.staff.stay.board({ propertyId: b.property.id })).rejects.toMatchObject(no);
    await expect(a.staff.stay.get({ id: stay.id })).rejects.toMatchObject(no);
    await expect(owner.stay.get({ id: stay.id, propertyId: a.property.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      data: { record: 'stay' },
    });
    await expect(a.staff.stay.update({ id: stay.id, idVerified: true })).rejects.toMatchObject(no);
    await expect(
      a.staff.stay.extend({ id: stay.id, checkOut: stayOf(b, 0, 3).checkOut }),
    ).rejects.toMatchObject(no);
    await expect(a.staff.stay.checkOut({ id: stay.id })).rejects.toMatchObject(no);
    await expect(a.staff.stay.checkOutQuote({ id: stay.id })).rejects.toMatchObject(no);
    await expect(a.staff.stay.checkInRooms({ reservationId: booked.id })).rejects.toMatchObject(no);
    await expect(owner.stay.get({ id: stay.id })).resolves.toMatchObject({ status: 'in_house' });
  });

  it('a reservation of B is not checked in through A', async () => {
    const { owner, a, b } = await estate();

    const booked = await owner.reservation.create({
      ...stayOf(b, 0, 1),
      guests: [guest],
      confirm: true,
    });

    await expect(a.staff.stay.checkIn({ reservationId: booked.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(
      owner.stay.checkIn({ reservationId: booked.id, propertyId: a.property.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'reservation' } });
  });

  it('a group of B is not checked in or out through A', async () => {
    const { owner, a, b } = await estate();

    const { groupId } = await owner.reservation.createGroup({
      ...stayOf(b, 0, 1),
      groupName: 'Choir',
      stage: 'confirm',
      rooms: [{ roomTypeId: b.roomType.id, ratePlanId: b.plan.id, quantity: 2 }],
    });

    await expect(
      owner.stay.checkInGroup({ propertyId: a.property.id, groupId }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'reservation' } });
    await expect(
      a.staff.stay.checkOutGroup({ propertyId: b.property.id, groupId }),
    ).rejects.toMatchObject(refused(b.property.id));
  });
});
