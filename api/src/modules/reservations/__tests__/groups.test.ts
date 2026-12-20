import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { estate } from '#/test/estate.ts';
import { addCustomer } from '#/test/fake-core.ts';
import {
  clientAs,
  type Client,
  eventsOf,
  guest,
  hotel,
  type Hotel,
  newOrg,
  NIGHT,
  stayOf,
} from '#/test/helpers.ts';

const booking = (place: Hotel, nights = 1) => ({
  ...stayOf(place, 0, nights),
  groupName: 'Choir',
  masterFolio: true,
  stage: 'confirm' as const,
  rooms: place.rooms.slice(0, 2).map((room, i) => ({
    roomTypeId: place.roomType.id,
    ratePlanId: place.plan.id,
    roomId: room.id,
    guest: { firstName: `Singer ${i + 1}` },
  })),
});

const suiteOf = async (client: Client, place: Hotel) => {
  const roomType = await client.roomType.create({
    propertyId: place.property.id,
    code: 'STE',
    name: 'Suite',
  });

  const room = await client.room.create({
    propertyId: place.property.id,
    roomTypeId: roomType.id,
    number: '301',
  });

  await client.rate.create({
    ratePlanId: place.plan.id,
    roomTypeId: roomType.id,
    amount: 2 * NIGHT,
  });

  return { roomTypeId: roomType.id, ratePlanId: place.plan.id, roomId: room.id, guest };
};

const refOf = (place: Hotel, result: { groupId: string }) => ({
  propertyId: place.property.id,
  groupId: result.groupId,
});

describe('group reservations', () => {
  it('books multiple room types together, keeps each occupant and can retry the booking', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);
    const suite = await suiteOf(client, place);
    const contact = addCustomer(org, { firstName: 'Tour manager' });
    const common = booking(place, 2);

    const input = {
      ...common,
      organizer: { customerId: contact.id },
      companyId: 'choir-company',
      idempotencyKey: randomUUID(),
      rooms: [...common.rooms.slice(0, 1), suite],
    };

    const [first, retry] = await Promise.all([
      client.reservation.createGroup(input),
      client.reservation.createGroup(input),
    ]);

    expect(retry).toEqual(first);
    await expect(
      client.reservation.createGroup({ ...input, groupName: 'A different party' }),
    ).rejects.toMatchObject({
      code: 'TAKEN',
      data: { field: 'idempotencyKey' },
    });
    const group = refOf(place, first);
    const listed = await client.reservation.getGroup(group);
    expect(listed.rooms).toHaveLength(2);
    expect(listed.rooms).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ roomNumber: '101', guestName: 'Singer 1' }),
        expect.objectContaining({ roomNumber: '301', roomTypeName: 'Suite' }),
      ]),
    );
    expect(listed.masterFolio?.totals.charges).toBe(0);

    const folios = (await client.folio.list({ propertyId: place.property.id })).items;

    // Each room's folio names the group, so a charge moves within it first.
    expect(folios.map(({ groupId, reservationGroupId }) => [groupId, reservationGroupId])).toEqual(
      expect.arrayContaining([
        [first.groupId, null],
        [null, first.groupId],
        [null, first.groupId],
      ]),
    );
    expect(folios).toHaveLength(3);
    expect(
      (await client.reservation.list(group)).items.map((r) => [r.customerId, r.companyId]),
    ).toEqual([
      [contact.id, 'choir-company'],
      [contact.id, 'choir-company'],
    ]);
    expect(
      (
        await client.availability.search({
          propertyId: input.propertyId,
          checkIn: input.checkIn,
          checkOut: input.checkOut,
        })
      ).items
        .map((i) => i.available)
        .toSorted((a, b) => a - b),
    ).toEqual([0, 1]);

    await expect(client.stay.checkInGroup(group)).resolves.toEqual({ count: 2 });
    await expect(client.stay.checkInGroup(group)).resolves.toEqual({ count: 0 });
    const master = await client.folio.get({ id: listed.masterFolio?.id ?? '' });
    expect(master).toMatchObject({ groupName: 'Choir', totals: { charges: 6 * NIGHT } });
    expect(master.items).toHaveLength(4);

    for (const room of listed.rooms) {
      await expect(client.reservation.get({ id: room.id })).resolves.toMatchObject({
        folio: { totals: { charges: 0 } },
        stay: { status: 'in_house' },
      });
    }
  });

  it('rolls back every room, folio and event when the final room cannot sell; concurrent groups cannot split the last rooms', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);
    const input = booking(place);
    const extra = await suiteOf(client, place);
    await expect(
      client.reservation.createGroup({ ...input, rooms: [...input.rooms, extra, extra] }),
    ).rejects.toMatchObject({
      code: 'GROUP_SHORT',
      data: { shortages: [expect.objectContaining({ roomTypeName: 'Suite', needed: 2 })] },
    });
    expect((await client.reservation.list({ propertyId: place.property.id })).items).toHaveLength(
      0,
    );
    expect((await client.folio.list({ propertyId: place.property.id })).items).toHaveLength(0);
    expect((await eventsOf(org)).filter((e) => e.type === 'pms.reservation.created')).toHaveLength(
      0,
    );

    const attempts = await Promise.allSettled([
      client.reservation.createGroup(input),
      client.reservation.createGroup({ ...input, rooms: input.rooms.toReversed() }),
    ]);

    expect(attempts.filter((a) => a.status === 'fulfilled')).toHaveLength(1);
    const refused = attempts.find((result) => result.status === 'rejected');
    expect(refused?.reason).toMatchObject({ code: 'GROUP_SHORT' });
    expect((await client.reservation.list({ propertyId: place.property.id })).items).toHaveLength(
      2,
    );
  });

  it('saves a rooming list together after a group hold, including room swaps and later confirmation', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const input = booking(place);

    const result = await client.reservation.createGroup({
      ...input,
      stage: 'hold',
      heldUntil: new Date(Date.now() + 3_600_000).toISOString(),
      masterFolio: false,
      rooms: input.rooms.map(({ roomTypeId, ratePlanId }) => ({ roomTypeId, ratePlanId })),
    });

    const group = refOf(place, result);
    const list = await client.reservation.getGroup(group);
    expect(list.masterFolio).toBeNull();
    await expect(client.stay.checkInGroup(group)).rejects.toMatchObject({ code: 'WRONG_STATUS' });
    await client.reservation.confirmGroup(group);
    await expect(client.stay.checkInGroup(group)).rejects.toMatchObject({ code: 'ROOM_REQUIRED' });

    const assignments = list.rooms.map((r, i) => ({
      id: r.id,
      roomId: place.rooms[i]?.id,
      guest: { firstName: `Roommate ${i + 1}` },
    }));

    await client.reservation.setRoomingList({ ...group, rooms: assignments });
    await expect(
      client.reservation.setRoomingList({
        ...group,
        rooms: assignments.map((entry) => ({ id: entry.id, roomId: place.rooms[0]?.id })),
      }),
    ).rejects.toMatchObject({ code: 'ROOM_TAKEN' });
    expect((await client.reservation.getGroup(group)).rooms.map((r) => r.roomNumber)).toEqual([
      '101',
      '102',
    ]);
    await client.reservation.setRoomingList({
      ...group,
      rooms: assignments.map((entry, i) => ({ id: entry.id, roomId: place.rooms[1 - i]?.id })),
    });
    await client.room.setStatus({ id: place.rooms[0]?.id ?? '', status: 'vacant_dirty' });
    await expect(client.stay.checkInGroup(group)).rejects.toMatchObject({ code: 'ROOM_NOT_READY' });
    expect(
      (await client.reservation.getGroup(group)).rooms.map((r) => [
        r.roomNumber,
        r.guestName,
        r.status,
      ]),
    ).toEqual([
      ['102', 'Roommate 1', 'confirmed'],
      ['101', 'Roommate 2', 'confirmed'],
    ]);
    await client.room.setStatus({ id: place.rooms[0]?.id ?? '', status: 'vacant_clean' });
    await client.stay.checkInGroup(group);
    await expect(client.reservation.get({ id: result.reservationId })).resolves.toMatchObject({
      folio: { totals: { charges: NIGHT } },
    });
  });

  it('scopes the rooming list, master bill, confirmation, check-in and check-out by tenant and permission', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const input = booking(place);
    const group = refOf(place, await client.reservation.createGroup(input));
    const other = clientAs(newOrg());
    const denied = clientAs(org, []);
    const viewer = clientAs(org, [PERMISSIONS.reservationView]);

    const edit = {
      ...group,
      rooms: [{ id: (await client.reservation.getGroup(group)).rooms[0]?.id ?? '', roomId: null }],
    };

    for (const [actor, code] of [
      [other, 'NOT_FOUND'],
      [denied, 'NOT_ALLOWED'],
    ] as const) {
      await expect(actor.reservation.getGroup(group)).rejects.toMatchObject({ code });
      await expect(actor.reservation.setRoomingList(edit)).rejects.toMatchObject({ code });
      await expect(actor.reservation.confirmGroup(group)).rejects.toMatchObject({ code });
      await expect(
        actor.reservation.holdGroup({
          ...group,
          heldUntil: new Date(Date.now() + 3_600_000).toISOString(),
        }),
      ).rejects.toMatchObject({ code });
      await expect(actor.stay.checkInGroup(group)).rejects.toMatchObject({ code });
      await expect(actor.stay.checkOutGroup(group)).rejects.toMatchObject({ code });
    }

    await expect(other.reservation.createGroup(input)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(denied.reservation.createGroup(input)).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
    await expect(
      clientAs(org, [PERMISSIONS.reservationManage]).reservation.createGroup(input),
    ).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: PERMISSIONS.reservationConfirm },
    });
    await expect(viewer.reservation.getGroup(group)).resolves.toMatchObject({ masterFolio: null });
  });
});

describe('a group belongs to one property', () => {
  it('refuses a reservation that names another property’s group', async () => {
    const { owner, a, b } = await estate();
    const { groupId } = await owner.reservation.createGroup(booking(a));

    await expect(
      owner.reservation.create({ ...stayOf(b, 3, 4), guests: [guest], groupId }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY', data: { field: 'groupId' } });

    await expect(
      owner.reservation.create({ ...stayOf(a, 3, 4), guests: [guest], groupId }),
    ).resolves.toMatchObject({ groupId, propertyId: a.property.id });
  });
});
